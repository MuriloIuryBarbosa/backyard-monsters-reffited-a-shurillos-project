using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

internal static class LauncherUpdater
{
    internal const string Repository = "MuriloIuryBarbosa/backyard-monsters-reffited-a-shurillos-project";
    internal const string InstallerName = "Quintal-dos-Monstros-Setup.exe";
    private const string TagPrefix = "launcher-v";
    private const int MaxInstallerBytes = 150 * 1024 * 1024;
    private static readonly Uri LatestRelease = new Uri("https://api.github.com/repos/" + Repository + "/releases/latest");
    private static readonly Uri PublishedManifest = new Uri(new Uri(LauncherBuild.PublicOrigin), "launcher-release.json");

    internal static async Task<bool> CheckAndInstall(Action<Version> installing, CancellationToken cancellation, Action checkFailed = null)
    {
        Version assembly = typeof(LauncherUpdater).Assembly.GetName().Version;
        var current = new Version(assembly.Major, assembly.Minor, assembly.Build);
        using (var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }))
        {
            client.DefaultRequestHeaders.UserAgent.ParseAdd("QuintalDosMonstros/" + current);
            client.MaxResponseContentBufferSize = 512 * 1024;

            Update update = await ReadPublishedRelease(client, PublishedManifest, cancellation);
            if (update == null && !cancellation.IsCancellationRequested)
                update = await ReadPublishedRelease(client, LatestRelease, cancellation);
            if (cancellation.IsCancellationRequested) return false;
            if (update == null)
            {
                if (checkFailed != null) checkFailed();
                return false;
            }
            if (update.Version <= current) return false;
            installing(update.Version);
            string directory = Path.Combine(Path.GetTempPath(), "QuintalDosMonstros-" + Guid.NewGuid().ToString("N"));
            string installer = Path.Combine(directory, InstallerName);
            try
            {
                Directory.CreateDirectory(directory);
                using (var download = CancellationTokenSource.CreateLinkedTokenSource(cancellation))
                {
                    download.CancelAfter(TimeSpan.FromMinutes(2));
                    await Download(client, update, installer, download.Token);
                }
                cancellation.ThrowIfCancellationRequested();
                using (var process = Process.Start(new ProcessStartInfo(installer, "--update")
                {
                    WorkingDirectory = directory, UseShellExecute = false, CreateNoWindow = true
                }))
                {
                    if (process == null) return false;
                    return await Task.Run(() =>
                    {
                        process.WaitForExit();
                        return process.ExitCode == 0;
                    });
                }
            }
            catch (Exception error)
            {
                if (!UpdateFailure(error)) throw;
                return false;
            }
            finally
            {
                try
                {
                    File.Delete(installer);
                    if (Directory.Exists(directory)) Directory.Delete(directory);
                }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }
    }

    private static async Task<Update> ReadPublishedRelease(HttpClient client, Uri address, CancellationToken cancellation)
    {
        try
        {
            using (var check = CancellationTokenSource.CreateLinkedTokenSource(cancellation))
            {
                check.CancelAfter(TimeSpan.FromSeconds(6));
                using (var response = await client.GetAsync(address, check.Token))
                {
                    response.EnsureSuccessStatusCode();
                    return ParsePublishedRelease(await response.Content.ReadAsStringAsync());
                }
            }
        }
        catch (Exception error)
        {
            if (!UpdateFailure(error)) throw;
            return null;
        }
    }

    internal static Update ParseRelease(string json, Version current)
    {
        var release = ParsePublishedRelease(json);
        return release != null && release.Version > current ? release : null;
    }

    internal static Update ParsePublishedRelease(string json)
    {
        var release = new JavaScriptSerializer().Deserialize<GitHubRelease>(json);
        Version version;
        if (release == null || release.draft || release.prerelease || release.assets == null ||
            string.IsNullOrEmpty(release.tag_name) ||
            !Regex.IsMatch(release.tag_name, @"\Alauncher-v(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\z") ||
            !Version.TryParse(release.tag_name.Substring(TagPrefix.Length), out version) ||
            version.Major > 65534 || version.Minor > 65534 || version.Build > 65534)
            return null;

        var url = new Uri("https://github.com/" + Repository + "/releases/download/" + release.tag_name + "/" + InstallerName);
        foreach (var asset in release.assets)
        {
            if (asset != null && asset.name == InstallerName && asset.state == "uploaded" &&
                asset.size > 0 && asset.size <= MaxInstallerBytes && asset.browser_download_url == url.AbsoluteUri &&
                asset.digest != null && Regex.IsMatch(asset.digest, @"\Asha256:[a-fA-F0-9]{64}\z"))
                return new Update(version, url, asset.size, asset.digest.Substring(7));
        }
        return null;
    }

    internal static bool AllowedDownload(Uri url)
    {
        if (url == null || url.Scheme != Uri.UriSchemeHttps || !url.IsDefaultPort ||
            url.UserInfo.Length != 0 || url.Fragment.Length != 0) return false;
        return url.Host == "github.com" || url.Host == "release-assets.githubusercontent.com" || url.Host == "objects.githubusercontent.com";
    }

    private static async Task Download(HttpClient client, Update update, string path, CancellationToken cancellation)
    {
        Uri url = update.Url;
        for (int redirects = 0; redirects < 6; redirects++)
        {
            if (!AllowedDownload(url)) throw new InvalidDataException("Destino de atualização inválido.");
            using (var response = await client.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, cancellation))
            {
                int status = (int)response.StatusCode;
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308)
                {
                    Uri destination = response.Headers.Location;
                    if (destination == null) throw new InvalidDataException("Redirecionamento inválido.");
                    url = new Uri(url, destination);
                    continue;
                }
                response.EnsureSuccessStatusCode();
                if (response.Content.Headers.ContentLength.HasValue && response.Content.Headers.ContentLength.Value != update.Size)
                    throw new InvalidDataException("O tamanho do instalador difere da publicação.");

                using (var input = await response.Content.ReadAsStreamAsync())
                using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, 65536, true))
                {
                    byte[] buffer = new byte[65536];
                    long received = 0;
                    int count;
                    while ((count = await input.ReadAsync(buffer, 0, buffer.Length, cancellation)) != 0)
                    {
                        received += count;
                        if (received > update.Size) throw new InvalidDataException("O instalador excede o tamanho publicado.");
                        await output.WriteAsync(buffer, 0, count, cancellation);
                    }
                    if (received != update.Size) throw new InvalidDataException("O download do instalador está incompleto.");
                }
                VerifyInstaller(path, update);
                return;
            }
        }
        throw new InvalidDataException("O download excedeu o limite de redirecionamentos.");
    }

    internal static void VerifyInstaller(string path, Update update)
    {
        using (var stream = File.OpenRead(path))
        using (var sha = SHA256.Create())
        {
            string actual = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
            if (!string.Equals(actual, update.Digest, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("O SHA-256 do instalador difere da publicação.");
        }
        var file = FileVersionInfo.GetVersionInfo(path);
        if (new Version(file.FileMajorPart, file.FileMinorPart, file.FileBuildPart) != update.Version)
            throw new InvalidDataException("A versão do instalador difere da publicação.");
    }

    private static bool UpdateFailure(Exception error)
    {
        return error is HttpRequestException || error is IOException || error is InvalidDataException ||
            error is OperationCanceledException || error is InvalidOperationException || error is ArgumentException ||
            error is UnauthorizedAccessException || error is Win32Exception || error is CryptographicException;
    }

    internal sealed class Update
    {
        internal readonly Version Version;
        internal readonly Uri Url;
        internal readonly int Size;
        internal readonly string Digest;

        internal Update(Version version, Uri url, int size, string digest)
        {
            Version = version;
            Url = url;
            Size = size;
            Digest = digest;
        }
    }

    private sealed class GitHubRelease
    {
        public string tag_name { get; set; }
        public bool draft { get; set; }
        public bool prerelease { get; set; }
        public GitHubAsset[] assets { get; set; }
    }

    private sealed class GitHubAsset
    {
        public string name { get; set; }
        public string state { get; set; }
        public int size { get; set; }
        public string digest { get; set; }
        public string browser_download_url { get; set; }
    }
}
