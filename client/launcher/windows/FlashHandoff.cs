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
    private int stopped;

    internal FlashHandoff(string movie)
    {
        this.movie = movie;
        byte[] nonce = new byte[24];
        using (var random = RandomNumberGenerator.Create()) random.GetBytes(nonce);
        route = "/" + BitConverter.ToString(nonce).Replace("-", "").ToLowerInvariant() + "/";
        listener.Start();
        host = "127.0.0.1:" + ((IPEndPoint)listener.LocalEndpoint).Port.ToString(CultureInfo.InvariantCulture);
    }

    internal string MovieUrl { get { return "http://" + host + route + "QuintalDosMonstros.swf"; } }

    // Only the game session reaches this listener. The website cookie and password stay in the panel.
    internal async Task<bool> Deliver(byte[] session)
    {
        using (var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(35)))
        using (deadline.Token.Register(Dispose))
            return await Task.Run(() => Serve(session)).ConfigureAwait(false);
    }

    private bool Serve(byte[] session)
    {
        bool movieSent = false;
        while (Volatile.Read(ref stopped) == 0)
        {
            TcpClient client;
            try { client = listener.AcceptTcpClient(); }
            catch (SocketException) { if (Volatile.Read(ref stopped) != 0) return false; throw; }
            catch (InvalidOperationException) { if (Volatile.Read(ref stopped) != 0) return false; throw; }
            using (client)
            {
                client.ReceiveTimeout = 2000;
                client.SendTimeout = 6000;
                using (var stream = client.GetStream())
                {
                    try
                    {
                        string path = ReadPath(stream);
                        if (path == route + "QuintalDosMonstros.swf")
                        {
                            using (var file = File.OpenRead(movie))
                            {
                                WriteHeaders(stream, "200 OK", "application/x-shockwave-flash", file.Length);
                                file.CopyTo(stream);
                            }
                            movieSent = true;
                        }
                        else if (movieSent && path == route + "session" && Volatile.Read(ref stopped) == 0)
                        {
                            WriteHeaders(stream, "200 OK", "application/json", session.Length);
                            stream.Write(session, 0, session.Length);
                            return true;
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
        return false;
    }

    private string ReadPath(NetworkStream stream)
    {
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
            if (request.Length != 3 || request[0] != "GET" || !request[2].StartsWith("HTTP/1.", StringComparison.Ordinal))
                return null;
            foreach (string line in lines)
            {
                if (line.StartsWith("Host:", StringComparison.OrdinalIgnoreCase) && line.Substring(5).Trim() == host)
                    return request[1];
            }
            return null;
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
        if (Interlocked.Exchange(ref stopped, 1) == 0) listener.Stop();
    }
}
