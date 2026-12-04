using System;
using System.Collections.Generic;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

internal sealed class FlashChatRelay : IDisposable
{
    private readonly Uri origin;
    private readonly JavaScriptSerializer json = new JavaScriptSerializer();
    private readonly object gate = new object();
    private long lastConnectionId;
    private Connection connection;
    private bool disposed;

    internal FlashChatRelay(Uri origin) { this.origin = origin; }

    internal byte[] Exchange(byte[] body)
    {
        var packet = json.Deserialize<ExchangeRequest>(Encoding.UTF8.GetString(body));
        if (packet == null || packet.id <= 0 ||
            (packet.action != "open" && packet.action != "poll" && packet.action != "close"))
            throw new ArgumentException("Invalid chat request.");
        lock (gate)
        {
            if (disposed) return Encode(new ExchangeResponse("closed", new string[0]));
            if (packet.action == "open" && packet.id > lastConnectionId)
            {
                if (connection != null) connection.Dispose();
                lastConnectionId = packet.id;
                connection = new Connection(origin);
            }
            if (packet.id != lastConnectionId || connection == null)
                return Encode(new ExchangeResponse("closed", new string[0]));
            if (packet.action == "close")
            {
                connection.Dispose();
                connection = null;
                return Encode(new ExchangeResponse("closed", new string[0]));
            }
            return Encode(connection.Poll(packet.messages));
        }
    }

    private byte[] Encode(ExchangeResponse response) { return Encoding.UTF8.GetBytes(json.Serialize(response)); }

    public void Dispose()
    {
        lock (gate)
        {
            disposed = true;
            if (connection != null) connection.Dispose();
            connection = null;
        }
    }

    public sealed class ExchangeRequest
    {
        public long id { get; set; }
        public string action { get; set; }
        public string[] messages { get; set; }
    }

    public sealed class ExchangeResponse
    {
        public string state { get; private set; }
        public string[] messages { get; private set; }
        internal ExchangeResponse(string state, string[] messages) { this.state = state; this.messages = messages; }
    }

    private sealed class Connection : IDisposable
    {
        private const int MaxSocketMessage = 256 * 1024;
        private const int MaxQueuedMessages = 64;
        private readonly object gate = new object();
        private readonly CancellationTokenSource stop = new CancellationTokenSource();
        private readonly SemaphoreSlim readyToSend = new SemaphoreSlim(0);
        private readonly Queue<string> incoming = new Queue<string>();
        private readonly Queue<byte[]> outgoing = new Queue<byte[]>();
        private string state = "connecting";
        private int incomingBytes;

        internal Connection(Uri origin)
        {
            Task.Run(() => Run(origin));
        }

        internal ExchangeResponse Poll(string[] messages)
        {
            lock (gate)
            {
                if (state == "open" && messages != null)
                {
                    if (outgoing.Count + messages.Length > MaxQueuedMessages) Dispose();
                    else foreach (string message in messages)
                    {
                        if (message == null || Encoding.UTF8.GetByteCount(message) > 16 * 1024)
                        {
                            Dispose();
                            break;
                        }
                        outgoing.Enqueue(Encoding.UTF8.GetBytes(message));
                        readyToSend.Release();
                    }
                }
                var drained = incoming.ToArray();
                incoming.Clear();
                incomingBytes = 0;
                return new ExchangeResponse(state, drained);
            }
        }

        private async Task Run(Uri origin)
        {
            using (var socket = new ClientWebSocket())
            {
                try
                {
                    var address = new UriBuilder(new Uri(origin, "/play/chat"))
                    {
                        Scheme = origin.Scheme == Uri.UriSchemeHttps ? "wss" : "ws",
                        Port = origin.Port,
                    };
                    socket.Options.SetRequestHeader("Origin", origin.GetLeftPart(UriPartial.Authority));
                    using (var handshake = CancellationTokenSource.CreateLinkedTokenSource(stop.Token))
                    {
                        handshake.CancelAfter(TimeSpan.FromSeconds(12));
                        await socket.ConnectAsync(address.Uri, handshake.Token).ConfigureAwait(false);
                    }
                    lock (gate)
                    {
                        if (state == "closed") return;
                        state = "open";
                    }
                    var read = Read(socket);
                    var write = Write(socket);
                    await Task.WhenAny(read, write).ConfigureAwait(false);
                    Dispose();
                    await Task.WhenAll(read, write).ConfigureAwait(false);
                }
                catch (WebSocketException) { }
                catch (OperationCanceledException) { }
                catch (IOException) { }
                catch (InvalidOperationException) { }
                finally
                {
                    Dispose();
                    readyToSend.Dispose();
                    stop.Dispose();
                }
            }
        }

        private async Task Read(ClientWebSocket socket)
        {
            var buffer = new ArraySegment<byte>(new byte[8192]);
            using (var message = new MemoryStream())
            {
                while (!stop.IsCancellationRequested)
                {
                    var frame = await socket.ReceiveAsync(buffer, stop.Token).ConfigureAwait(false);
                    if (frame.MessageType != WebSocketMessageType.Text || message.Length + frame.Count > MaxSocketMessage)
                        return;
                    message.Write(buffer.Array, buffer.Offset, frame.Count);
                    if (!frame.EndOfMessage) continue;
                    int length = (int)message.Length;
                    var text = Encoding.UTF8.GetString(message.GetBuffer(), 0, length);
                    message.SetLength(0);
                    lock (gate)
                    {
                        if (incoming.Count >= MaxQueuedMessages || incomingBytes + length > 2 * MaxSocketMessage) return;
                        incoming.Enqueue(text);
                        incomingBytes += length;
                    }
                }
            }
        }

        private async Task Write(ClientWebSocket socket)
        {
            while (!stop.IsCancellationRequested)
            {
                await readyToSend.WaitAsync(stop.Token).ConfigureAwait(false);
                byte[] message;
                lock (gate) message = outgoing.Dequeue();
                await socket.SendAsync(new ArraySegment<byte>(message), WebSocketMessageType.Text, true, stop.Token)
                    .ConfigureAwait(false);
            }
        }

        public void Dispose()
        {
            lock (gate)
            {
                if (state == "closed") return;
                state = "closed";
                stop.Cancel();
            }
        }
    }
}
