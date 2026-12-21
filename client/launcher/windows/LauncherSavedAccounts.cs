using System;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private readonly SavedLauncherAccounts savedAccounts = new SavedLauncherAccounts(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), AccountApi.Server);
    private readonly ComboBox savedAccountPicker = new ComboBox
    {
        DropDownStyle = ComboBoxStyle.DropDownList, AccessibleName = "Contas salvas",
        Width = AccountCardWidth, DropDownWidth = 450,
    };
    private readonly Label savedAccountCaption = Caption("Contas salvas");
    private readonly Label savedAccountWarning = CardCopy("Algumas contas salvas não puderam ser carregadas. Entre novamente para atualizar os dados.");
    private readonly FlowLayoutPanel manualLoginFields = Flow(true);
    private readonly CheckBox rememberLogin = RememberAccountOption();
    private readonly CheckBox rememberRegistration = RememberAccountOption();
    private Button forgetSavedAccount;

    private static CheckBox RememberAccountOption()
    {
        return new CheckBox
        {
            Text = "Salvar conta e senha neste PC", Checked = true, AutoSize = true,
            ForeColor = LauncherTheme.Paper, Margin = new Padding(0, 6, 0, 0),
        };
    }

    private void BuildSavedAccountPicker()
    {
        LauncherTheme.StyleChoices(savedAccountPicker);
        savedAccountPicker.Items.Add("Outra conta");
        savedAccountPicker.SelectedIndex = 0;
        loginPanel.Controls.Add(savedAccountCaption);
        loginPanel.Controls.Add(savedAccountPicker);
        savedAccountWarning.ForeColor = LauncherTheme.Error;
        savedAccountWarning.Visible = false;
        loginPanel.Controls.Add(savedAccountWarning);
        forgetSavedAccount = Button("Esquecer conta selecionada", ForgetSelectedAccount);
        CardButton(forgetSavedAccount, Padding.Empty);
        LauncherTheme.Link(forgetSavedAccount);
        forgetSavedAccount.Visible = false;
        savedAccountPicker.SelectedIndexChanged += delegate
        {
            bool manual = !(savedAccountPicker.SelectedItem is SavedLauncherAccount);
            manualLoginFields.Visible = manual;
            forgetSavedAccount.Visible = !manual;
            email.Clear();
            password.Clear();
            revealPassword.Checked = false;
            rememberLogin.Checked = true;
            Note("");
        };
    }

    private void RefreshSavedAccountPicker()
    {
        bool incomplete;
        var accounts = savedAccounts.List(out incomplete);
        savedAccountPicker.BeginUpdate();
        try
        {
            savedAccountPicker.Items.Clear();
            savedAccountPicker.Items.Add("Outra conta");
            savedAccountPicker.Items.AddRange(accounts);
            savedAccountPicker.SelectedIndex = 0;
        }
        finally { savedAccountPicker.EndUpdate(); }
        savedAccountCaption.Visible = savedAccountPicker.Visible = accounts.Length != 0;
        savedAccountWarning.Visible = incomplete;
    }

    private void UseManualLogin(string address)
    {
        savedAccountPicker.SelectedIndex = 0;
        email.Text = address;
        password.Clear();
    }

    private void ForgetSelectedAccount()
    {
        var selected = savedAccountPicker.SelectedItem as SavedLauncherAccount;
        if (selected == null) return;
        try
        {
            savedAccounts.Remove(selected.id);
            RefreshSavedAccountPicker();
            Note("Conta esquecida neste computador.");
        }
        catch (Exception error)
        {
            if (!SavedLauncherAccounts.StorageError(error)) throw;
            Note("Não foi possível esquecer a conta neste computador.", true);
        }
    }

    private bool SaveLoginChoice(PlayerAccount user, string enteredPassword, bool remember, bool existingOnly = false)
    {
        try
        {
            if (remember) savedAccounts.Save(user, enteredPassword, existingOnly);
            else savedAccounts.Remove(user.id);
            return true;
        }
        catch (Exception error)
        {
            if (!SavedLauncherAccounts.StorageError(error)) throw;
            return false;
        }
    }
}
