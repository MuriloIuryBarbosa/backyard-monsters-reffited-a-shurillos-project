using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

internal sealed class FlashHandoff : IDisposable
{
    private readonly TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
    private readonly string route;
    private readonly string host;
    private readonly string movie;
    private readonly Action<bool> openFriends;
    private readonly FlashChatRelay chat = new FlashChatRelay(AccountApi.Server);
    private readonly TaskCompletionSource<bool> delivered = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
    private int stopped;

    internal FlashHandoff(string movie, Action<bool> openFriends)
    {
        this.movie = movie;
        this.openFriends = openFriends;
        byte[] nonce = new byte[24];
        using (var random = RandomNumberGenerator.Create()) random.GetBytes(nonce);
        route = "/" + BitConverter.ToString(nonce).Replace("-", "").ToLowerInvariant() + "/";
        listener.Start();
        host = "127.0.0.1:" + ((IPEndPoint)listener.LocalEndpoint).Port.ToString(CultureInfo.InvariantCulture);
    }

    internal string MovieUrl { get { return "http://" + host + route + "QuintalDosMonstros.swf"; } }

    // The website cookie and password stay in the panel. The game can use its own session and chat.
    internal Task<bool> Deliver(byte[] session)
    {
        Task.Run(() =>
        {
            try { Serve(session); }
            finally { Dispose(); }
        });
        return WaitForSession();
    }

    private async Task<bool> WaitForSession()
    {
        using (var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(35)))
        using (deadline.Token.Register(() => { if (delivered.TrySetResult(false)) Dispose(); }))
            return await delivered.Task.ConfigureAwait(false);
    }

    private void Serve(byte[] session)
    {
        bool movieSent = false;
        while (Volatile.Read(ref stopped) == 0)
        {
            TcpClient client;
            try { client = listener.AcceptTcpClient(); }
            catch (SocketException) { if (Volatile.Read(ref stopped) != 0) return; throw; }
            catch (InvalidOperationException) { if (Volatile.Read(ref stopped) != 0) return; throw; }
            using (client)
            {
                client.ReceiveTimeout = 2000;
                client.SendTimeout = 6000;
                using (var stream = client.GetStream())
                {
                    try
                    {
                        string method;
                        byte[] body;
                        string path = ReadPath(stream, out method, out body);
                        if (method == "GET" && path == route + "QuintalDosMonstros.swf")
                        {
                            using (var file = File.OpenRead(movie))
                            {
                                WriteHeaders(stream, "200 OK", "application/x-shockwave-flash", file.Length);
                                file.CopyTo(stream);
                            }
                            movieSent = true;
                        }
                        else if (movieSent && session != null && method == "GET" && path == route + "session")
                        {
                            WriteHeaders(stream, "200 OK", "application/json", session.Length);
                            stream.Write(session, 0, session.Length);
                            session = null;
                            delivered.TrySetResult(true);
                        }
                        else if (movieSent && session == null && method == "POST" &&
                            (path == route + "friends" || path == route + "invite"))
                        {
                            WriteHeaders(stream, "200 OK", "text/plain", 2);
                            stream.WriteByte((byte)'O');
                            stream.WriteByte((byte)'K');
                            openFriends(path == route + "invite");
                        }
                        else if (movieSent && session == null && method == "POST" && path == route + "chat")
                        {
                            byte[] response;
                            try { response = chat.Exchange(body); }
                            catch (ArgumentException) { WriteHeaders(stream, "400 Bad Request", "text/plain", 0); continue; }
                            catch (InvalidOperationException) { WriteHeaders(stream, "400 Bad Request", "text/plain", 0); continue; }
                            WriteHeaders(stream, "200 OK", "application/json", response.Length);
                            stream.Write(response, 0, response.Length);
                        }
                        else
                        {
                            WriteHeaders(stream, "404 Not Found", "text/plain", 0);
                        }
                    }
                    catch (IOException) { }
                }
            }
        }
    }

    private string ReadPath(NetworkStream stream, out string method, out byte[] body)
    {
        method = null;
        body = null;
        var header = new StringBuilder();
        var elapsed = Stopwatch.StartNew();
        while (header.Length < 8192 && elapsed.ElapsedMilliseconds < 2000)
        {
            int value = stream.ReadByte();
            if (value < 0) break;
            header.Append((char)value);
            int length = header.Length;
            if (length < 4 || header[length - 4] != '\r' || header[length - 3] != '\n'
                || header[length - 2] != '\r' || header[length - 1] != '\n') continue;

            string[] lines = header.ToString().Split(new[] { "\r\n" }, StringSplitOptions.None);
            string[] request = lines[0].Split(' ');
            if (request.Length != 3 || !request[2].StartsWith("HTTP/1.", StringComparison.Ordinal))
                return null;
            bool localHost = false;
            int bodyLength = 0;
            foreach (string line in lines)
            {
                if (line.StartsWith("Host:", StringComparison.OrdinalIgnoreCase) && line.Substring(5).Trim() == host)
                    localHost = true;
                if (line.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase) &&
                    !int.TryParse(line.Substring(15).Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out bodyLength))
                {
                    return null;
                }
            }
            int maxBodyLength = request[1] == route + "chat" ? 16384 : 1024;
            if (!localHost || bodyLength > maxBodyLength) return null;
            body = new byte[bodyLength];
            int received = 0;
            while (received < bodyLength)
            {
                if (elapsed.ElapsedMilliseconds >= 2000) return null;
                int count = stream.Read(body, received, bodyLength - received);
                if (count == 0) return null;
                received += count;
            }
            method = request[0];
            return request[1];
        }
        return null;
    }

    private static void WriteHeaders(NetworkStream stream, string status, string type, long length)
    {
        byte[] headers = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + "\r\nContent-Type: " + type
            + "\r\nContent-Length: " + length.ToString(CultureInfo.InvariantCulture)
            + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n");
        stream.Write(headers, 0, headers.Length);
    }

    public void Dispose()
    {
        if (Interlocked.Exchange(ref stopped, 1) == 0)
        {
            listener.Stop();
            chat.Dispose();
            delivered.TrySetResult(false);
        }
    }
}
