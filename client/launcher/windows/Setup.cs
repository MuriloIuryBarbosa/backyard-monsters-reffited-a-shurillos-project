using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;
using System.Windows.Forms;

internal static class Setup
{
    private const string Launcher = "Quintal dos Monstros.exe";
    private const string Shortcut = "Quintal dos Monstros.lnk";
    private static readonly string[] Files = { Launcher, "QuintalDosMonstros.swf", "FlashPlayer.exe", "LICENSE.txt", "NOTICE.txt" };

    [STAThread]
    private static int Main(string[] args)
    {
        bool automatic = args.Length == 1 && args[0] == "--update";
        if (args.Length > 0 && !automatic) return 1;
        Application.EnableVisualStyles();
        if (!automatic && MessageBox.Show("Instalar o Quintal dos Monstros para este usuário?",
            "Instalação do Quintal dos Monstros", MessageBoxButtons.OKCancel,
            MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.OK) return 0;

        try
        {
            string directory;
            string target;
            using (var installation = new Mutex(false, @"Local\QuintalDosMonstros.Install"))
            {
                try
                {
                    if (!installation.WaitOne(TimeSpan.FromSeconds(30))) return 1;
                }
                catch (AbandonedMutexException) { }
                try
                {
                    directory = Install(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
                    target = Path.Combine(directory, Launcher);
                    CreateShortcut(Environment.GetFolderPath(Environment.SpecialFolder.Programs), target, directory);
                    CreateShortcut(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), target, directory);
                }
                finally { installation.ReleaseMutex(); }
            }
            using (Process.Start(new ProcessStartInfo(target)
            {
                WorkingDirectory = directory, UseShellExecute = false, CreateNoWindow = true
            })) { }
            return 0;
        }
        catch (Exception error)
        {
            if (!automatic)
                MessageBox.Show("Não foi possível concluir a instalação." + Environment.NewLine + error.Message,
                    "Quintal dos Monstros", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static string Install(string localData)
    {
        string versions = Path.Combine(localData, "QuintalDosMonstros", "versoes");
        Directory.CreateDirectory(versions);
        using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
        {
            if (stream == null) throw new InvalidDataException("O instalador está incompleto.");
            string target = Path.Combine(versions, Digest(stream));
            stream.Position = 0;
            using (var archive = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                if (Directory.Exists(target))
                {
                    Verify(archive, target);
                    return target;
                }
                string staging = Path.Combine(versions, "instalacao-" + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(staging);
                try
                {
                    foreach (string name in Files)
                    {
                        Entry(archive, name).ExtractToFile(Path.Combine(staging, name));
                    }
                    Verify(archive, staging);
                    try { Directory.Move(staging, target); }
                    catch (IOException)
                    {
                        if (!Directory.Exists(target)) throw;
                        Verify(archive, target);
                    }
                }
                finally
                {
                    if (Directory.Exists(staging))
                    {
                        foreach (string name in Files) File.Delete(Path.Combine(staging, name));
                        Directory.Delete(staging);
                    }
                }
                return target;
            }
        }
    }

    private static ZipArchiveEntry Entry(ZipArchive archive, string name)
    {
        var entry = archive.GetEntry(name);
        if (entry == null || entry.Length == 0) throw new InvalidDataException("Arquivo ausente no pacote: " + name);
        return entry;
    }

    private static void Verify(ZipArchive archive, string directory)
    {
        foreach (string name in Files)
        {
            using (Stream expected = Entry(archive, name).Open())
            using (Stream installed = File.OpenRead(Path.Combine(directory, name)))
            {
                if (Digest(expected) != Digest(installed)) throw new InvalidDataException("Arquivo de instalação inconsistente: " + name);
            }
        }
    }

    private static string Digest(Stream stream)
    {
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
    }

    private static void CreateShortcut(string folder, string target, string directory)
    {
        Type shellType = Type.GetTypeFromProgID("WScript.Shell");
        if (shellType == null) throw new InvalidOperationException("Windows Script Host não está disponível para criar os atalhos.");
        dynamic shell = Activator.CreateInstance(shellType);
        dynamic link = null;
        try
        {
            link = shell.CreateShortcut(Path.Combine(folder, Shortcut));
            link.TargetPath = target;
            link.WorkingDirectory = directory;
            link.Description = "Abrir o painel e jogar na VPS do Quintal dos Monstros";
            link.Save();
        }
        finally
        {
            if (link != null) Marshal.FinalReleaseComObject(link);
            Marshal.FinalReleaseComObject(shell);
        }
    }
}
