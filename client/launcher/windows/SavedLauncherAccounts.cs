using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

internal sealed class SavedLauncherAccounts
{
    private readonly string directory;
    private readonly byte[] entropy;
    private readonly string lockName;

    internal SavedLauncherAccounts(string localData, Uri server)
    {
        // Installed versions live in a different directory. Isolate credentials by server.
        entropy = Encoding.UTF8.GetBytes("QuintalDosMonstros/contas/" + server.GetLeftPart(UriPartial.Authority));
        using (var sha = SHA256.Create())
        {
            string serverKey = BitConverter.ToString(sha.ComputeHash(entropy)).Replace("-", "").ToLowerInvariant();
            directory = Path.Combine(localData, "QuintalDosMonstros", "contas", serverKey);
            string profileKey = BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(directory.ToUpperInvariant()))).Replace("-", "");
            lockName = @"Global\QuintalDosMonstros.Contas." + profileKey;
        }
    }

    private string AccountPath(int id)
    {
        return Path.Combine(directory, id.ToString(CultureInfo.InvariantCulture) + ".dat");
    }

    internal SavedLauncherAccount[] List(out bool incomplete)
    {
        incomplete = false;
        var accounts = new List<SavedLauncherAccount>();
        string[] files;
        try { files = Directory.GetFiles(directory, "*.dat"); }
        catch (DirectoryNotFoundException) { return accounts.ToArray(); }
        catch (Exception error)
        {
            if (!StorageError(error)) throw;
            incomplete = true;
            return accounts.ToArray();
        }

        foreach (string file in files)
        {
            int id;
            if (!int.TryParse(Path.GetFileNameWithoutExtension(file), NumberStyles.None,
                CultureInfo.InvariantCulture, out id)) continue;
            try
            {
                var account = Read(id);
                account.password = null;
                accounts.Add(account);
            }
            catch (FileNotFoundException) { }
            catch (Exception error)
            {
                if (!StorageError(error)) throw;
                incomplete = true;
            }
        }
        return accounts.OrderBy(account => account.username, StringComparer.CurrentCultureIgnoreCase)
            .ThenBy(account => account.email, StringComparer.OrdinalIgnoreCase).ToArray();
    }

    internal SavedLauncherAccount Read(int id)
    {
        byte[] encrypted = null;
        WithLock(() => encrypted = File.ReadAllBytes(AccountPath(id)));
        byte[] plain = ProtectedData.Unprotect(encrypted, entropy, DataProtectionScope.CurrentUser);
        try
        {
            var account = new JavaScriptSerializer().Deserialize<SavedLauncherAccount>(Encoding.UTF8.GetString(plain));
            if (account == null || account.id != id || id <= 0 || string.IsNullOrWhiteSpace(account.username) ||
                string.IsNullOrWhiteSpace(account.email) || string.IsNullOrEmpty(account.password))
                throw new InvalidDataException("Conta salva inválida.");
            return account;
        }
        finally { Array.Clear(plain, 0, plain.Length); }
    }

    internal void Save(PlayerAccount user, string password, bool existingOnly = false)
    {
        WithLock(() =>
        {
            if (existingOnly && !Contains(user.id)) return;
            var account = new SavedLauncherAccount { id = user.id, username = user.username, email = user.email, password = password };
            byte[] plain = Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(account));
            byte[] encrypted;
            try { encrypted = ProtectedData.Protect(plain, entropy, DataProtectionScope.CurrentUser); }
            finally { Array.Clear(plain, 0, plain.Length); }

            Directory.CreateDirectory(directory);
            string destination = AccountPath(user.id);
            string temporary = Path.Combine(directory, Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                File.WriteAllBytes(temporary, encrypted);
                // Replace the account atomically, including on repeated logins.
                if (File.Exists(destination)) File.Replace(temporary, destination, null);
                else File.Move(temporary, destination);
            }
            finally { File.Delete(temporary); }
        });
    }

    internal bool Contains(int id) { return File.Exists(AccountPath(id)); }

    internal void Remove(int id)
    {
        WithLock(() =>
        {
            try { File.Delete(AccountPath(id)); }
            catch (DirectoryNotFoundException) { }
        });
    }

    private void WithLock(Action operation)
    {
        // Two launcher versions can be open during an update or an account switch.
        using (var mutex = new Mutex(false, lockName))
        {
            try
            {
                if (!mutex.WaitOne(TimeSpan.FromSeconds(5)))
                    throw new IOException("As contas salvas estão em uso.");
            }
            catch (AbandonedMutexException) { }
            try { operation(); }
            finally { mutex.ReleaseMutex(); }
        }
    }

    internal static bool StorageError(Exception error)
    {
        return error is IOException || error is UnauthorizedAccessException || error is CryptographicException ||
            error is SecurityException || error is ArgumentException || error is InvalidOperationException ||
            error is WaitHandleCannotBeOpenedException;
    }
}

public sealed class SavedLauncherAccount
{
    public int id { get; set; }
    public string username { get; set; }
    public string email { get; set; }
    public string password { get; set; }

    public override string ToString() { return username + " · " + email; }
}
