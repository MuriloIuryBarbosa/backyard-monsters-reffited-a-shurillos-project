using System;
using System.Drawing;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private const int AccountCardWidth = 278;
    private readonly Panel workspace = new Panel { Dock = DockStyle.Fill };
    private readonly Panel home = new Panel { Dock = DockStyle.Fill };
    private readonly Panel startupUpdate = new Panel { Dock = DockStyle.Fill, Visible = false, BackColor = LauncherTheme.Canvas };
    private readonly Label startupUpdateTitle = new Label { AutoSize = true, Text = "Buscando atualizações…" };
    private readonly Label startupUpdateDetail = Caption("Consultando a versão publicada no GitHub.");
    private readonly Label accessFeedback = CardCopy("");
    private readonly ProgressBar startupUpdateProgress = new ProgressBar { Width = 335, Height = 7, Style = ProgressBarStyle.Marquee };
    private readonly Label section = new Label { AutoSize = true };
    private readonly ToolTip navigationTips = new ToolTip { InitialDelay = 350, ReshowDelay = 150, AutoPopDelay = 6000 };
    private readonly FlowLayoutPanel registrationPanel = Flow(true);
    private readonly TextBox registerName = new TextBox { AccessibleName = "Nome do jogador", MaxLength = 12 };
    private readonly TextBox registerEmail = new TextBox { AccessibleName = "E-mail do cadastro" };
    private readonly TextBox registerPassword = new TextBox { AccessibleName = "Senha do cadastro", UseSystemPasswordChar = true };
    private readonly ComboBox registerLanguage = Choices(Languages);
    private Button homeNav;
    private Button friendsNav;
    private Button modNav;
    private Button accountNav, shopNav;
    private Button[] navigation;
    private Label[] navigationGroups;
    private Button playButton;
    private Button registerButton;
    private Panel currentView;

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        LauncherTheme.StyleCaption(Handle);
    }

    private void BuildShell()
    {
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 1 };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 190));
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        layout.Controls.Add(BuildNavigation(), 0, 0);
        layout.Controls.Add(BuildWorkspace(), 1, 0);
        Controls.Add(layout);
    }

    private Control BuildNavigation()
    {
        var rail = new Panel { Dock = DockStyle.Fill, BackColor = LauncherTheme.Rail, Margin = Padding.Empty };
        var menu = Flow(true);
        menu.Dock = DockStyle.Top;
        menu.AutoSize = true;
        menu.Padding = new Padding(14, 4, 0, 4);
        var brand = new Panel { Dock = DockStyle.Top, Height = 90, BackColor = LauncherTheme.Rail };
        var name = new Label
        {
            Text = "Quintal dos\r\nMonstros", AutoSize = true, Font = LauncherTheme.Brand,
            ForeColor = LauncherTheme.Paper, Location = new Point(57, 15),
        };
        brand.Controls.Add(new LauncherMark { Size = new Size(36, 36), Location = new Point(14, 16) });
        brand.Controls.Add(name);
        homeNav = Button("Início", () => ShowView(home, homeNav));
        friendsNav = AsyncButton("Amigos", async delegate
        {
            if (account == null)
            {
                ShowView(home, homeNav);
                Note("Entre no painel para acessar suas amizades.", true);
                return;
            }
            ShowView(friendsTab, friendsNav);
            await LoadFriends();
        });
        chatNav = Button("Chat", () => ShowView(chatTab, chatNav));
        modNav = AsyncButton("Moderação", async delegate
        {
            if (!Moderator) return;
            ShowView(modTab, modNav);
            await LoadDatabase(DatabaseView.Overview, 1);
        });
        accountNav = Button("Minha conta", OpenAccountSettings);
        shopNav = Button("Loja de Shiny", () => ShowView(shopTab, shopNav));
        rankingNav = AsyncButton("Ranking", async delegate
        {
            ShowView(rankingTab, rankingNav);
            await LoadRanking(rankingPage);
        });
        attackNav = AsyncButton("Ataques", async delegate
        {
            ShowView(attackHistoryTab, attackNav);
            section.Text = "Histórico de ataques";
            await LoadAttackHistory(false, 1);
        });
        newsNav = AsyncButton("Notícias", async delegate
        {
            ShowView(newsTab, newsNav);
            ShowNewsReader();
            await LoadNews();
        });
        logoffButton = AsyncButton("Sair da conta", SignOut);
        SetNavigationIcon(homeNav, NavigationIcon.Home);
        SetNavigationIcon(rankingNav, NavigationIcon.Ranking);
        SetNavigationIcon(attackNav, NavigationIcon.Attack);
        SetNavigationIcon(friendsNav, NavigationIcon.Friends);
        SetNavigationIcon(chatNav, NavigationIcon.Chat);
        SetNavigationIcon(newsNav, NavigationIcon.News);
        SetNavigationIcon(shopNav, NavigationIcon.Shiny);
        SetNavigationIcon(modNav, NavigationIcon.Shield);
        navigation = new[] { homeNav, friendsNav, chatNav, rankingNav, attackNav, newsNav, accountNav, shopNav, modNav };
        sidebarIdentity.Width = 156;
        sidebarIdentity.AutoEllipsis = true;
        sidebarIdentity.AutoSize = false;
        sidebarIdentity.Height = 28;
        sidebarIdentity.Font = LauncherTheme.Strong;
        sidebarIdentity.ForeColor = LauncherTheme.Accent;
        sidebarIdentity.Location = new Point(19, 61);
        brand.Controls.Add(sidebarIdentity);
        navigationGroups = new[] { NavigationGroup("JOGO"), NavigationGroup("COMUNIDADE"),
            NavigationGroup("CONTA"), NavigationGroup("GESTÃO") };
        AddNavigationGroup(menu, navigationGroups[0], homeNav, rankingNav, attackNav);
        AddNavigationGroup(menu, navigationGroups[1], friendsNav, chatNav, newsNav);
        AddNavigationGroup(menu, navigationGroups[2], shopNav);
        AddNavigationGroup(menu, navigationGroups[3], modNav);
        var scroll = new Panel { Dock = DockStyle.Fill, AutoScroll = true };
        scroll.Controls.Add(menu);
        rail.Controls.Add(scroll);
        rail.Controls.Add(brand);
        rail.Controls.Add(new Panel { Dock = DockStyle.Right, Width = 1, BackColor = LauncherTheme.Line });
        return rail;
    }

    private static Label NavigationGroup(string text)
    {
        return new Label { Text = text, AutoSize = false, Width = 156, Height = 19, Font = LauncherTheme.Small,
            ForeColor = LauncherTheme.Muted, Margin = new Padding(7, 6, 0, 1) };
    }

    private static void AddNavigationGroup(FlowLayoutPanel menu, Label label, params Button[] buttons)
    {
        menu.Controls.Add(label);
        foreach (var button in buttons)
        {
            SidebarButton(button);
            menu.Controls.Add(button);
        }
    }

    private static void SidebarButton(Button button)
    {
        button.AutoSize = false;
        button.MinimumSize = new Size(0, 33);
        button.Size = new Size(156, 33);
        button.Margin = new Padding(0, 0, 0, 2);
        button.Padding = new Padding(12, 0, 0, 0);
        button.TextAlign = ContentAlignment.MiddleLeft;
        var rounded = button as RoundedLauncherButton;
        if (rounded != null) rounded.EnableSidebarMotion();
    }

    private void SetNavigationIcon(Button button, NavigationIcon icon, bool iconOnly = false)
    {
        var rounded = button as RoundedLauncherButton;
        if (rounded != null) rounded.SetNavigationIcon(icon, iconOnly);
        UpdateNavigationBadge(button, 0);
    }

    private void UpdateNavigationBadge(Button button, int count)
    {
        var rounded = button as RoundedLauncherButton;
        if (rounded != null) rounded.SetBadgeCount(count);
        string description = count > 0 ? button.Text + " (" + count + ")" : button.Text;
        if (button.AccessibleName == description) return;
        button.AccessibleName = description;
        navigationTips.SetToolTip(button, description);
    }

    private void UtilityButton(Button button, NavigationIcon icon)
    {
        button.AutoSize = false;
        button.Dock = DockStyle.Fill;
        button.MinimumSize = new Size(0, 0);
        button.Padding = Padding.Empty;
        button.Margin = new Padding(0, 0, 6, 0);
        button.TextAlign = ContentAlignment.MiddleCenter;
        SetNavigationIcon(button, icon, true);
        var rounded = button as RoundedLauncherButton;
        if (rounded != null) rounded.EnableSidebarMotion();
        LauncherTheme.Navigation(button, false);
    }

    private void SetNavigationVisibility(bool signedIn)
    {
        foreach (var item in navigation) item.Visible = signedIn;
        foreach (var group in navigationGroups) group.Visible = signedIn;
        navigationGroups[3].Visible = Moderator;
        modNav.Visible = Moderator;
        modNav.Text = CanManageRoles ? "Administração" : "Moderação";
        UpdateNavigationBadge(modNav, 0);
        notificationNav.Visible = signedIn;
        notificationNav.Parent.Visible = signedIn;
        manageNewsButton.Visible = Moderator;
        editCarouselButton.Visible = Moderator;
        logoffButton.Visible = signedIn;
        UpdateServerCountLink();
        if (!signedIn) ResetCommunity();
    }

    private void SetNavigationEnabled(bool enabled)
    {
        foreach (var item in navigation) item.Enabled = enabled;
        logoffButton.Enabled = enabled;
        rankingTab.Enabled = newsTab.Enabled = attackHistoryTab.Enabled = enabled;
        incomingFriendsNotice.Enabled = enabled;
        notificationNav.Enabled = enabled;
        notificationsTab.Enabled = enabled;
        serverCounters.Enabled = enabled;
    }

    private Control BuildWorkspace()
    {
        var frame = new TableLayoutPanel
        {
            Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3, Margin = Padding.Empty,
        };
        frame.RowStyles.Add(new RowStyle(SizeType.Absolute, 70));
        frame.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        frame.RowStyles.Add(new RowStyle(SizeType.Absolute, 42));
        var header = new Panel { Dock = DockStyle.Fill, Margin = Padding.Empty, Padding = new Padding(24, 0, 24, 0) };
        section.Font = LauncherTheme.Heading;
        section.Location = new Point(22, 20);
        var notice = BuildNotifications();
        header.Controls.Add(section);
        header.Controls.Add(serverCounters);
        header.Controls.Add(notice);
        workspace.Margin = new Padding(24, 0, 24, 0);
        workspace.Controls.AddRange(new Control[] { home, accountTab, friendsTab, chatTab, rankingTab, attackHistoryTab, newsTab, shopTab, modTab, notificationsTab });
        workspace.Controls.Add(BuildStartupUpdate());
        BuildHome();
        frame.Controls.Add(header, 0, 0);
        frame.Controls.Add(workspace, 0, 1);
        var footer = new Panel { Dock = DockStyle.Fill, Margin = Padding.Empty, BackColor = LauncherTheme.Rail };
        footer.Controls.Add(status);
        footer.Controls.Add(BuildIncomingFriendsNotice());
        footer.Controls.Add(new Label
        {
            Dock = DockStyle.Right, Width = 116, Padding = new Padding(0, 0, 20, 0),
            Text = "v" + typeof(LauncherForm).Assembly.GetName().Version.ToString(3),
            TextAlign = ContentAlignment.MiddleRight, ForeColor = LauncherTheme.Muted, Font = LauncherTheme.Small,
        });
        frame.Controls.Add(footer, 0, 2);
        return frame;
    }

    private Control BuildStartupUpdate()
    {
        var centering = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 1 };
        centering.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        centering.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var card = Flow(true);
        card.Dock = DockStyle.None;
        card.Anchor = AnchorStyles.None;
        card.AutoSize = true;
        card.AutoSizeMode = AutoSizeMode.GrowAndShrink;
        card.BackColor = LauncherTheme.Surface;
        card.Padding = new Padding(26, 22, 26, 24);
        card.Controls.Add(new LauncherMark());
        startupUpdateTitle.ForeColor = LauncherTheme.Paper;
        startupUpdateTitle.Font = LauncherTheme.Heading;
        card.Controls.Add(startupUpdateTitle);
        card.Controls.Add(startupUpdateDetail);
        startupUpdateProgress.Margin = new Padding(3, 12, 0, 0);
        card.Controls.Add(startupUpdateProgress);
        centering.Controls.Add(card, 0, 0);
        startupUpdate.Controls.Add(centering);
        return startupUpdate;
    }

    private void BuildHome()
    {
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 1 };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 364));
        var cover = BuildCarousel();
        var side = new Panel
        {
            Dock = DockStyle.Fill, BackColor = LauncherTheme.Surface, BorderStyle = BorderStyle.FixedSingle,
            Margin = new Padding(16, 0, 0, 0), Padding = new Padding(20, 20, 20, 20),
        };
        side.Controls.Add(signedInPanel);
        side.Controls.Add(registrationPanel);
        side.Controls.Add(loginPanel);
        layout.Controls.Add(cover, 0, 0);
        layout.Controls.Add(side, 1, 0);
        home.Controls.Add(layout);
    }

    private void BuildRegistration()
    {
        registrationPanel.Padding = Padding.Empty;
        registrationPanel.AutoScroll = true;
        registrationPanel.Controls.Add(CardTitle("Criar conta"));
        registrationPanel.Controls.Add(Caption("Nome do jogador"));
        registrationPanel.Controls.Add(LauncherTheme.Field(registerName, AccountCardWidth));
        registrationPanel.Controls.Add(Caption("E-mail"));
        registrationPanel.Controls.Add(LauncherTheme.Field(registerEmail, AccountCardWidth));
        registrationPanel.Controls.Add(Caption("Senha (mín. 8 caracteres e 1 símbolo)"));
        registrationPanel.Controls.Add(LauncherTheme.Field(registerPassword, AccountCardWidth));
        registrationPanel.Controls.Add(rememberRegistration);
        registrationPanel.Controls.Add(Caption("Idioma do jogo"));
        registerLanguage.Width = AccountCardWidth;
        registerLanguage.AccessibleName = "Idioma do cadastro";
        registrationPanel.Controls.Add(registerLanguage);
        registerButton = AsyncButton("Criar conta", () => RunWithButtonText(registerButton, "Criando conta…", Register));
        LauncherTheme.Primary(registerButton);
        CardButton(registerButton, new Padding(0, 12, 0, 4));
        registrationPanel.Controls.Add(registerButton);
        var back = Button("Voltar para o login", () => ShowRegistration(false));
        CardButton(back, Padding.Empty);
        LauncherTheme.Link(back);
        registrationPanel.Controls.Add(back);
    }

    private void ShowRegistration(bool show)
    {
        loginPanel.Visible = account == null && !show;
        registrationPanel.Visible = account == null && show;
        AcceptButton = account == null ? (show ? registerButton : signInButton) : null;
        savedAccountPicker.SelectedIndex = 0;
        rememberRegistration.Checked = true;
        registerPassword.Clear();
        password.Clear();
        revealPassword.Checked = false;
        Note("");
    }

    private async System.Threading.Tasks.Task Register()
    {
        if (string.IsNullOrWhiteSpace(registerName.Text) || string.IsNullOrWhiteSpace(registerEmail.Text)
            || string.IsNullOrWhiteSpace(registerPassword.Text))
        {
            Note("Preencha o nome de jogador, o e-mail e a senha.", true);
            return;
        }
        try
        {
            var result = await api.Send<AuthResponse>("POST", "register", new
            {
                username = registerName.Text.Trim(), email = registerEmail.Text.Trim(),
                password = registerPassword.Text, language = (string)registerLanguage.SelectedItem,
            });
            if (!UiActive) return;
            if (result != null && result.verificationRequired)
            {
                ShowRegistration(false);
                email.Text = registerEmail.Text.Trim();
                Note("Conta criada. Verifique-a no Discord antes de entrar no painel.");
            }
            else if (result != null && result.user != null)
            {
                bool savedChoice = SaveLoginChoice(result.user, registerPassword.Text, rememberRegistration.Checked);
                SetAccount(result.user);
                Note(savedChoice ? "Conta criada. Seu jogo está pronto para iniciar." :
                    "Conta criada, mas não foi possível salvá-la neste computador.", !savedChoice);
            }
            else
            {
                Note("O servidor não confirmou a criação da conta.", true);
            }
        }
        finally { if (UiActive) registerPassword.Clear(); }
    }

    private void ShowView(Panel view, Button selected)
    {
        currentView = view;
        section.Text = view == friendsTab ? "Amigos" : view == chatTab ? "Chat" : view == newsTab ? "Notícias" :
            view == notificationsTab ? "Notificações" : selected.Text;
        if (account != null) AcceptButton = view == home ? playButton : null;
        foreach (Button button in navigation)
            LauncherTheme.Navigation(button, button == selected);
        foreach (Control panel in workspace.Controls) panel.Visible = panel == view;
        Note("");
        LauncherTheme.Navigation(notificationNav, view == notificationsTab);
        UpdateNotifications();
        if (view == chatTab)
        {
            ClearChatNotification();
            StartChat();
            chatLog.SelectionStart = chatLog.TextLength;
            chatLog.ScrollToCaret();
            chatInput.Focus();
        }
    }

    private static Label CardTitle(string text)
    {
        return new Label
        {
            Text = text, AutoSize = true, ForeColor = LauncherTheme.Paper,
            Font = LauncherTheme.Heading, Margin = new Padding(0, 0, 0, 8),
        };
    }

    private static Label CardCopy(string text)
    {
        return new Label
        {
            Text = text, AutoSize = true, MaximumSize = new Size(AccountCardWidth, 0), ForeColor = LauncherTheme.Muted,
            Font = LauncherTheme.Body, Margin = new Padding(0, 0, 0, 16),
        };
    }

    private async System.Threading.Tasks.Task RunWithButtonText(Button button, string pending, Func<System.Threading.Tasks.Task> action)
    {
        string label = button.Text;
        button.Text = pending;
        try { await action(); }
        finally { if (UiActive) button.Text = label; }
    }

    private static void CardButton(Button button, Padding margin)
    {
        button.AutoSize = false;
        button.Size = new Size(AccountCardWidth, 41);
        button.Margin = margin;
    }
}
