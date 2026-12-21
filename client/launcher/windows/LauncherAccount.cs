using System;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private readonly Panel accountTab = new Panel { Dock = DockStyle.Fill };
    private readonly Panel shopTab = new Panel { Dock = DockStyle.Fill };
    private readonly Label sidebarIdentity = Caption("");
    private readonly Label accountName = CardTitle("");
    private readonly Label currentAddress = CardCopy("");
    private readonly TextBox newAddress = new TextBox { MaxLength = 254 };
    private readonly TextBox addressPassword = new TextBox { UseSystemPasswordChar = true, MaxLength = 256 };
    private readonly TextBox currentPassword = new TextBox { UseSystemPasswordChar = true, MaxLength = 256 };
    private readonly TextBox newPassword = new TextBox { UseSystemPasswordChar = true, MaxLength = 72 };
    private readonly TextBox confirmPassword = new TextBox { UseSystemPasswordChar = true, MaxLength = 72 };

    private void OpenAccountSettings()
    {
        if (account == null) return;
        ShowView(accountTab, accountNav);
    }

    private void RefreshAccountSettings()
    {
        sidebarIdentity.Visible = account != null;
        sidebarIdentity.Text = account == null ? "" : account.username;
        sidebarIdentity.AccessibleName = account == null ? "Usuário desconectado" : "Usuário conectado: " + account.username;
        accountName.Text = account == null ? "" : account.username;
        currentAddress.Text = account == null ? "" : account.email;
        newAddress.Clear();
        addressPassword.Clear();
        currentPassword.Clear();
        newPassword.Clear();
        confirmPassword.Clear();
        language.SelectedItem = account == null ? Languages[0] : account.language;
        if (language.SelectedIndex < 0) language.SelectedIndex = 0;
    }

    private void BuildAccountSettings()
    {
        var layout = Flow(false);
        layout.WrapContents = true;
        layout.AutoScroll = true;
        var profile = SettingsCard(286);
        profile.Controls.Add(accountName);
        profile.Controls.Add(AsyncButton("Ver meu perfil", () => ViewPlayerProfile(account.id)));
        profile.Controls.Add(AsyncButton("Missão Fan-Tástico", OpenFanQuest));
        profile.Controls.Add(Caption("E-mail atual"));
        profile.Controls.Add(currentAddress);
        profile.Controls.Add(Caption("Idioma do jogo"));
        language.Width = 240;
        language.AccessibleName = "Idioma do jogo";
        profile.Controls.Add(language);
        profile.Controls.Add(AsyncButton("Salvar idioma", async () =>
        {
            var result = await api.Send<AuthResponse>("PATCH", "preferences", new { language = (string)language.SelectedItem });
            account = result.user;
            Note("Idioma salvo. Ele será usado ao abrir o jogo novamente.");
        }));

        var emailCard = SettingsCard(286);
        emailCard.Controls.Add(CardTitle("Alterar e-mail"));
        AddSettingsField(emailCard, "Novo e-mail", newAddress);
        AddSettingsField(emailCard, "Senha atual", addressPassword);
        emailCard.Controls.Add(AsyncButton("Atualizar e-mail", ChangeAccountEmail));

        var passwordCard = SettingsCard(286);
        passwordCard.Controls.Add(CardTitle("Alterar senha"));
        AddSettingsField(passwordCard, "Senha atual", currentPassword);
        AddSettingsField(passwordCard, "Nova senha (8 caracteres e 1 símbolo)", newPassword);
        AddSettingsField(passwordCard, "Confirme a nova senha", confirmPassword);
        passwordCard.Controls.Add(AsyncButton("Atualizar senha", ChangeAccountPassword));

        layout.Controls.AddRange(new Control[] { profile, emailCard, passwordCard });
        accountTab.Controls.Add(layout);
    }

    private async Task ChangeAccountEmail()
    {
        string address = newAddress.Text.Trim();
        if (address.Length == 0 || string.IsNullOrWhiteSpace(addressPassword.Text))
        {
            Note("Informe o novo e-mail e a senha atual.", true);
            return;
        }
        await SaveAccountCredentials(new { change = "email", email = address, currentPassword = addressPassword.Text },
            address.ToLowerInvariant(), addressPassword.Text, "E-mail atualizado. Entre com o novo endereço.");
    }

    private async Task ChangeAccountPassword()
    {
        if (string.IsNullOrWhiteSpace(currentPassword.Text) || newPassword.Text.Trim().Length < 8 ||
            newPassword.Text != confirmPassword.Text)
        {
            Note("Informe a senha atual e confirme a nova senha.", true);
            return;
        }
        await SaveAccountCredentials(new { change = "password", password = newPassword.Text, currentPassword = currentPassword.Text },
            account.email, newPassword.Text, "Senha atualizada. Entre novamente com a nova senha.");
    }

    private async Task SaveAccountCredentials(object change, string signInEmail, string signInPassword, string confirmation)
    {
        bool gameOpen = flash != null && !flash.HasExited;
        var message = "A alteração encerra as sessões desta conta. Você precisará entrar novamente.";
        if (gameOpen) message += " Salve o quintal antes de continuar.";
        if (!Confirm(message)) return;

        var updated = new PlayerAccount { id = account.id, username = account.username, email = signInEmail };
        await api.Send<object>("PATCH", "credentials", change);
        bool savedChoice = SaveLoginChoice(updated, signInPassword, true, existingOnly: true);
        if (!UiActive) return;
        if (gameOpen && !flash.HasExited) flash.CloseMainWindow();
        SetAccount(null);
        email.Text = signInEmail;
        Note(savedChoice ? confirmation : confirmation + " Não foi possível atualizar a conta salva.", !savedChoice);
    }

    private static FlowLayoutPanel SettingsCard(int width)
    {
        var card = Flow(true);
        card.Dock = DockStyle.None;
        card.AutoSize = true;
        card.AutoSizeMode = AutoSizeMode.GrowAndShrink;
        card.MinimumSize = new Size(width, 152);
        card.Padding = new Padding(18);
        card.Margin = new Padding(0, 0, 12, 12);
        card.BackColor = LauncherTheme.Surface;
        return card;
    }

    private static void AddSettingsField(FlowLayoutPanel card, string label, TextBox field)
    {
        card.Controls.Add(Caption(label));
        field.AccessibleName = label;
        card.Controls.Add(LauncherTheme.Field(field, 240));
    }

    private void BuildShinyShop()
    {
        var cards = Flow(false);
        cards.WrapContents = true;
        cards.AutoScroll = true;
        foreach (int amount in new[] { 100, 500, 1200, 2500 })
        {
            var card = SettingsCard(220);
            var title = CardTitle(amount.ToString("N0") + " Shiny");
            title.ForeColor = LauncherTheme.Accent;
            card.Controls.Add(title);
            var purchase = LauncherTheme.Button("Comprar");
            purchase.Enabled = false;
            card.Controls.Add(purchase);
            cards.Controls.Add(card);
        }
        var availability = CardCopy("Compras em breve. Nenhum pacote está à venda.");
        availability.Dock = DockStyle.Top;
        availability.MaximumSize = Size.Empty;
        availability.Padding = new Padding(6, 10, 6, 16);
        shopTab.Controls.Add(cards);
        shopTab.Controls.Add(availability);
    }
}
