using System;
using System.IO;
using System.Net;
using System.Security;
using System.Threading;
using System.Windows.Forms;

internal static class AbrirJogo
{
    private static int fatalReported;

    [STAThread]
    private static void Main()
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.ThreadException += delegate(object sender, ThreadExceptionEventArgs args)
        {
            ReportFatal(args.Exception);
            Application.ExitThread();
        };
        AppDomain.CurrentDomain.UnhandledException += delegate(object sender, UnhandledExceptionEventArgs args)
        {
            var error = args.ExceptionObject as Exception;
            if (error != null) LauncherDiagnostics.Record(error);
        };
        try
        {
            using (var launcher = new LauncherForm()) Application.Run(launcher);
        }
        catch (Exception error) { ReportFatal(error); }
    }

    private static void ReportFatal(Exception error)
    {
        LauncherDiagnostics.Record(error);
        if (Interlocked.Exchange(ref fatalReported, 1) != 0) return;
        MessageBox.Show("O launcher encontrou uma falha inesperada. Abra o Quintal dos Monstros novamente.",
            "Quintal dos Monstros", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }
}

internal static class LauncherDiagnostics
{
    private static readonly object gate = new object();

    internal static void Record(Exception error)
    {
        try
        {
            string directory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "QuintalDosMonstros");
            // Store only exception types and stack traces. API responses and credentials can contain private data.
            string entry = DateTime.UtcNow.ToString("o") + " | Launcher " +
                typeof(AbrirJogo).Assembly.GetName().Version + Environment.NewLine;
            for (var cause = error; cause != null; cause = cause.InnerException)
                entry += cause.GetType().FullName + " (0x" + cause.HResult.ToString("X8") + ")" +
                    Environment.NewLine + cause.StackTrace + Environment.NewLine;
            lock (gate)
            {
                Directory.CreateDirectory(directory);
                File.AppendAllText(Path.Combine(directory, "launcher-errors.log"), entry + Environment.NewLine);
            }
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        catch (SecurityException) { }
    }
}
