using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm : Form
{
    private static readonly string[] Languages = { "Portuguese", "English", "French", "German", "Spanish", "Turkish" };
    private readonly string directory = Path.GetDirectoryName(typeof(LauncherForm).Assembly.Location);
    private readonly Label status = new Label { Dock = DockStyle.Fill, Padding = new Padding(24, 0, 12, 0),
        AutoEllipsis = true, TextAlign = ContentAlignment.MiddleLeft };
    private readonly TextBox email = new TextBox { AccessibleName = "E-mail" };
    private readonly TextBox password = new TextBox { AccessibleName = "Senha", UseSystemPasswordChar = true };
    private readonly CheckBox revealPassword = new CheckBox { Text = "Mostrar senha", AutoSize = true };
    private readonly ComboBox language = Choices(Languages);
    private readonly Panel friendsTab = new Panel { Dock = DockStyle.Fill };
    private readonly Panel modTab = new Panel { Dock = DockStyle.Fill };
    private readonly Panel modPlayers = new Panel { Dock = DockStyle.Fill };
    private readonly FlowLayoutPanel loginPanel = Flow(true);
    private readonly FlowLayoutPanel signedInPanel = Flow(true);
    private readonly Label identity = Caption("");
    private readonly Label homeRole = Caption("");
    private enum FriendView { Friends, Incoming, Outgoing, Search, Invites }
    private readonly ComboBox friendGroup = Choices("Amigos", "Recebidos", "Enviados", "Busca", "Convites");
    private readonly TextBox friendSearch = new TextBox { Width = 205, MaxLength = 30 };
    private readonly Panel referralPanel = new Panel { Dock = DockStyle.Fill, Visible = false, BackColor = LauncherTheme.Surface };
    private readonly TextBox referralCodeField = new TextBox { ReadOnly = true, AccessibleName = "Código de convite" };
    private readonly TextBox referralLinkField = new TextBox { ReadOnly = true, AccessibleName = "Link de convite" };
    private readonly Label referralPromotion = Caption("");
    private readonly Label referralSummary = Caption("");
    private readonly DataGridView friendRows = LauncherTheme.PlayerList("Jogador", "Nível", "Presença", "Vínculo", "Presente");
    private static readonly string[] PlayerStatuses = { "available", "banned", "archived", "active" };
    private readonly TextBox modSearch = new TextBox { Width = 205, MaxLength = 254 };
    private readonly ComboBox playerState = Choices("Ativas", "Banidas", "Arquivadas", "Não arquivadas");
    private readonly DataGridView playerRows = LauncherTheme.PlayerList("Jogador", "Situação", "Papel", "Shiny", "E-mail cadastrado");
    private readonly Label pageLabel = Caption("");
    private readonly Label playerActionSummary = Caption("Selecione uma conta para gerenciar.");
    private readonly Dictionary<string, Guid> pendingShiny = new Dictionary<string, Guid>();
    private readonly CancellationTokenSource closing = new CancellationTokenSource();
    private AccountApi api = new AccountApi();
    private Button signInButton;
    private Button roleChangeButton;
    private Button playerBanButton, playerArchiveButton, playerProfileButton, playerShinyButton, playerDisconnectGameButton;
    private Button playerPrevious, playerNext;
    private PlayerAccount account;
    private Process flash;
    private FlashHandoff activeHandoff;
    private bool busy;
    private volatile bool shuttingDown;
    private bool UiActive { get { return !shuttingDown && !Disposing && !IsDisposed; } }
    private FriendView? queuedFriendsView;
    private ReferralInvite referralInvite;
    private string searchedFriend = "";
    private string searchedPlayer = "";
    private int page = 1;
    private int pages = 1;
    private Button copyInviteCodeButton;
    private Button copyInviteLinkButton;
    private Button friendProfileButton, friendAddButton, friendAcceptButton, friendDeclineButton, friendRemoveButton;
    private Button selectGiftsButton, sendGiftsButton, sendAllGiftsButton;
    private readonly Label giftSelection = Caption("");
    private const int GiftSelectionColumn = 5;
    private const int GiftSendColumn = 6;

    internal LauncherForm()
    {
        Text = "Quintal dos Monstros";
        Icon = Icon.ExtractAssociatedIcon(typeof(LauncherForm).Assembly.Location);
        Font = LauncherTheme.Body;
        ForeColor = LauncherTheme.Paper;
        BackColor = LauncherTheme.Canvas;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1200, 666);
        MinimumSize = new Size(1024, 645);
        WindowState = FormWindowState.Maximized;
        BuildLogin();
        BuildRegistration();
        BuildAccount();
        BuildAccountSettings();
        BuildShinyShop();
        BuildFriends();
        BuildChat();
        BuildModeration();
        BuildCommunity();
        BuildAttackHistory();
        BuildShell();
        Activated += delegate
        {
            if (account == null) return;
            if (currentView == chatTab) ClearChatNotification();
            if (currentView == newsTab && newsReader.Visible) { unreadNews = 0; UpdateNotifications(); }
        };
        SetAccount(null);
        Note("");
        Shown += async delegate
        {
            overviewTimer.Start();
            carouselTimer.Start();
            RefreshOverview(this, EventArgs.Empty);
            RefreshCarousel(this, EventArgs.Empty);
            await Perform(ShowStartupUpdate);
        };
    }

    private void BuildLogin()
    {
        loginPanel.Padding = Padding.Empty;
        loginPanel.AutoScroll = true;
        loginPanel.Controls.Add(CardTitle("Entrar na conta"));
        loginPanel.Controls.Add(CardCopy("Entre com a mesma conta usada no navegador."));
        BuildSavedAccountPicker();
        manualLoginFields.Dock = DockStyle.None;
        manualLoginFields.AutoSize = true;
        manualLoginFields.AutoSizeMode = AutoSizeMode.GrowAndShrink;
        manualLoginFields.Padding = manualLoginFields.Margin = Padding.Empty;
        manualLoginFields.Controls.Add(Caption("E-mail"));
        manualLoginFields.Controls.Add(LauncherTheme.Field(email, AccountCardWidth));
        manualLoginFields.Controls.Add(Caption("Senha"));
        manualLoginFields.Controls.Add(LauncherTheme.Field(password, AccountCardWidth));
        revealPassword.ForeColor = LauncherTheme.Paper;
        revealPassword.Margin = new Padding(0, 6, 0, 0);
        revealPassword.CheckedChanged += delegate { password.UseSystemPasswordChar = !revealPassword.Checked; };
        manualLoginFields.Controls.Add(revealPassword);
        manualLoginFields.Controls.Add(rememberLogin);
        loginPanel.Controls.Add(manualLoginFields);
        signInButton = AsyncButton("Entrar", () => RunWithButtonText(signInButton, "Entrando…", SignIn));
        LauncherTheme.Primary(signInButton);
        CardButton(signInButton, new Padding(0, 18, 0, 8));
        loginPanel.Controls.Add(signInButton);
        loginPanel.Controls.Add(forgetSavedAccount);
        var register = Button("Criar conta", () => ShowRegistration(true));
        CardButton(register, new Padding(0, 0, 0, 4));
        loginPanel.Controls.Add(register);
        var reset = Button("Esqueci minha senha", () => OpenSite("senha"));
        CardButton(reset, Padding.Empty);
        LauncherTheme.Link(reset);
        loginPanel.Controls.Add(reset);
        accessFeedback.Visible = false;
        loginPanel.Controls.Add(accessFeedback);
    }

    private async Task SignIn()
    {
        revealPassword.Checked = false;
        var selected = savedAccountPicker.SelectedItem as SavedLauncherAccount;
        string enteredEmail = email.Text.Trim();
        string enteredPassword = password.Text;
        bool remember = rememberLogin.Checked;
        if (selected != null)
        {
            try
            {
                var saved = savedAccounts.Read(selected.id);
                enteredEmail = saved.email;
                enteredPassword = saved.password;
                remember = true;
            }
            catch (Exception error)
            {
                if (!SavedLauncherAccounts.StorageError(error)) throw;
                RefreshSavedAccountPicker();
                UseManualLogin(selected.email);
                Note("Não foi possível recuperar a senha salva. Entre novamente com sua senha.", true);
                return;
            }
        }
        if (string.IsNullOrWhiteSpace(enteredEmail) || string.IsNullOrEmpty(enteredPassword))
        {
            Note("Informe o e-mail e a senha.", true);
            return;
        }
        try
        {
            var result = await api.Send<AuthResponse>("POST", "login", new { email = enteredEmail, password = enteredPassword });
            if (!UiActive) return;
            if (result == null || result.user == null) throw new InvalidOperationException("O servidor não devolveu a conta.");
            if (selected != null && selected.id != result.user.id)
            {
                try { await api.Send<object>("POST", "logout"); }
                finally { SetAccount(null); }
                if (!UiActive) return;
                UseManualLogin(enteredEmail);
                Note("A conta salva foi alterada. Entre novamente com seu e-mail e sua senha.", true);
                return;
            }
            bool savedChoice = SaveLoginChoice(result.user, enteredPassword, remember);
            SetAccount(result.user);
            Note(savedChoice ? "Sessão iniciada no painel." :
                "Sessão iniciada, mas não foi possível atualizar as contas salvas.", !savedChoice);
        }
        catch (AccountApiException error)
        {
            if (UiActive && selected != null && (error.Status == HttpStatusCode.Forbidden ||
                error.Status == HttpStatusCode.BadRequest || error.Status == HttpStatusCode.Unauthorized))
                UseManualLogin(enteredEmail);
            throw;
        }
        finally { if (UiActive) password.Clear(); }
    }

    private void BuildAccount()
    {
        signedInPanel.Padding = Padding.Empty;
        signedInPanel.AutoScroll = true;
        signedInPanel.Controls.Add(CardTitle("Pronto para jogar"));
        identity.Font = LauncherTheme.Heading;
        identity.ForeColor = LauncherTheme.Accent;
        identity.MaximumSize = new Size(AccountCardWidth, 0);
        signedInPanel.Controls.Add(identity);
        signedInPanel.Controls.Add(homeRole);
        signedInPanel.Controls.Add(CardCopy("O Flash Player abre em outra janela com a conta acima."));
        playButton = AsyncButton("Jogar no Flash", () => RunWithButtonText(playButton, "Abrindo o jogo…", Play));
        LauncherTheme.Primary(playButton);
        CardButton(playButton, new Padding(0, 4, 0, 8));
        playButton.Height = 48;
        signedInPanel.Controls.Add(playButton);
        var manage = Button("Gerenciar conta", OpenAccountSettings);
        CardButton(manage, new Padding(0, 0, 0, 8));
        signedInPanel.Controls.Add(manage);
        editCarouselButton = AsyncButton("Editar carrossel e loja do jogo", EditCarousel);
        CardButton(editCarouselButton, new Padding(0, 0, 0, 8));
        signedInPanel.Controls.Add(editCarouselButton);
        var switchAccount = AsyncButton("Trocar de conta", SignOut);
        CardButton(switchAccount, Padding.Empty);
        LauncherTheme.Link(switchAccount);
        signedInPanel.Controls.Add(switchAccount);
    }

    private async Task SignOut()
    {
        bool gameOpen = flash != null && !flash.HasExited;
        if (gameOpen && !Confirm("Sair encerra a sessão no Flash. Salve o quintal antes de continuar. Sair da conta?")) return;

        await api.Send<object>("POST", "logout");
        if (!UiActive) return;
        SetAccount(null);
        if (gameOpen && !flash.HasExited) flash.CloseMainWindow();
        Note("Você saiu da conta.");
    }

    private void SetAccount(PlayerAccount user)
    {
        if (!UiActive) return;
        ResetChat();
        account = user;
        ClearAttackHistory();
        ShowRegistration(false);
        signedInPanel.Visible = user != null;
        playButton.Visible = user != null;
        SetNavigationVisibility(user != null);
        roleChangeButton.Visible = CanManageRoles;
        ResetInfrastructure();
        RefreshAccountSettings();
        SetFriendNotifications(user != null);
        ResetNotifications();
        if (!Moderator)
        {
            ClearModerationDatabase();
            ClearModerationEvents();
            ClearModerationShiny();
            fanQuestRequests.Rows.Clear();
        }
        ShowView(home, homeNav);
        if (user == null)
        {
            if (activeHandoff != null)
            {
                activeHandoff.Dispose();
                activeHandoff = null;
            }
            api.Dispose();
            api = new AccountApi();
            pendingShiny.Clear();
            referralInvite = null;
            friendRows.Rows.Clear();
            playerRows.Rows.Clear();
            friendSearch.Clear();
            modSearch.Clear();
            searchedFriend = "";
            searchedPlayer = "";
            friendGroup.SelectedIndex = (int)FriendView.Friends;
            queuedFriendsView = null;
            playerState.SelectedIndex = 0;
            page = 1;
            pages = 1;
            RefreshSavedAccountPicker();
            return;
        }
        identity.Text = user.username;
        homeRole.Text = CanManageRoles ? "Administração" : Moderator ? "Moderação" : "Jogador";
        StartChat();
        RefreshOpenNews(this, EventArgs.Empty);
    }

    private void BuildFriends()
    {
        var toolbar = Flow(false);
        toolbar.Controls.Add(friendGroup);
        toolbar.Controls.Add(LauncherTheme.Field(friendSearch, 228));
        friendGroup.AccessibleName = "Lista de amizades";
        friendSearch.AccessibleName = "Nome do jogador";
        toolbar.Controls.Add(AsyncButton("Buscar jogador", async delegate
        {
            string term = friendSearch.Text.Trim();
            if (term.Length < 2) { Note("Digite pelo menos dois caracteres.", true); return; }
            searchedFriend = term;
            friendGroup.SelectedIndex = (int)FriendView.Search;
            await LoadFriends();
        }));
        toolbar.Controls.Add(AsyncButton("Gerenciar convites", () => OpenFriendsView(FriendView.Invites)));
        toolbar.Controls.Add(AsyncButton("Atualizar", LoadFriends));
        friendGroup.SelectedIndexChanged += async delegate
        {
            if (currentView == friendsTab)
            {
                bool invites = (FriendView)friendGroup.SelectedIndex == FriendView.Invites;
                LauncherTheme.Navigation(friendsNav, !invites);
                LauncherTheme.Navigation(invitesNav, invites);
            }
            if (account != null && !busy) await Perform(LoadFriends);
        };

        var actions = Flow(false);
        friendProfileButton = AsyncButton("Ver perfil", ViewSelectedFriendProfile);
        friendAddButton = AsyncButton("Adicionar", () => ChangeFriend("request"));
        friendAcceptButton = AsyncButton("Aceitar", () => ChangeFriend("accept"));
        friendDeclineButton = AsyncButton("Recusar", () => ChangeFriend("decline"));
        friendRemoveButton = AsyncButton("Remover / cancelar", () => ChangeFriend("remove"));
        friendRemoveButton.ForeColor = LauncherTheme.Error;
        selectGiftsButton = Button("Selecionar todos", ToggleGiftSelection);
        sendGiftsButton = AsyncButton("Enviar presentes", SendGift);
        LauncherTheme.Primary(sendGiftsButton);
        sendAllGiftsButton = AsyncButton("Enviar para todos", SendAllGifts);
        copyInviteCodeButton = AsyncButton("Copiar código", CopyInviteCode);
        copyInviteLinkButton = AsyncButton("Copiar link", CopyInviteLink);
        actions.Controls.AddRange(new Control[] { friendProfileButton, friendAddButton, friendAcceptButton,
            friendDeclineButton, friendRemoveButton });
        var gifts = Flow(false);
        gifts.Controls.AddRange(new Control[] { selectGiftsButton, sendGiftsButton, sendAllGiftsButton, giftSelection });
        var footer = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 2, Margin = Padding.Empty };
        footer.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        footer.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        footer.Controls.Add(gifts, 0, 0);
        footer.Controls.Add(actions, 0, 1);

        var referralContent = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown,
            WrapContents = false, AutoScroll = true, Padding = new Padding(18) };
        var referralTitle = new Label { Text = "Convites para amigos", AutoSize = true, Font = LauncherTheme.Heading,
            ForeColor = LauncherTheme.Paper, Margin = new Padding(0, 0, 0, 8) };
        referralPromotion.Font = LauncherTheme.Body;
        referralPromotion.MaximumSize = new Size(900, 0);
        referralSummary.Font = LauncherTheme.Body;
        var codeRow = Flow(false);
        codeRow.Dock = DockStyle.None;
        codeRow.AutoSize = true;
        codeRow.WrapContents = true;
        codeRow.Controls.Add(LauncherTheme.Field(referralCodeField, 285));
        codeRow.Controls.Add(copyInviteCodeButton);
        var linkRow = Flow(false);
        linkRow.Dock = DockStyle.None;
        linkRow.AutoSize = true;
        linkRow.WrapContents = true;
        linkRow.Controls.Add(LauncherTheme.Field(referralLinkField, 660));
        linkRow.Controls.Add(copyInviteLinkButton);
        referralContent.Controls.AddRange(new Control[] {
            referralTitle, referralPromotion, Caption("Seu convite é permanente e pode ser compartilhado várias vezes."),
            AsyncButton("Gerar convite", LoadReferralInvite), Caption("Código de convite"), codeRow,
            Caption("Link para convite"), linkRow, referralSummary,
        });
        referralPanel.Controls.Add(referralContent);
        var friendContent = new Panel { Dock = DockStyle.Fill };
        friendContent.Controls.Add(friendRows);
        friendContent.Controls.Add(referralPanel);
        friendRows.ReadOnly = false;
        foreach (DataGridViewColumn column in friendRows.Columns) column.ReadOnly = true;
        friendRows.Columns.Add(new DataGridViewCheckBoxColumn { HeaderText = "Enviar", Name = "GiftSelection",
            FillWeight = 48, MinimumWidth = 65, SortMode = DataGridViewColumnSortMode.NotSortable,
            DefaultCellStyle = new DataGridViewCellStyle { Alignment = DataGridViewContentAlignment.MiddleCenter, Padding = Padding.Empty } });
        friendRows.Columns.Add(new DataGridViewButtonColumn { HeaderText = "Presente", Name = "GiftSend",
            Text = "Enviar", UseColumnTextForButtonValue = true, FillWeight = 70, MinimumWidth = 75,
            SortMode = DataGridViewColumnSortMode.NotSortable });
        friendRows.CellContentClick += async delegate(object sender, DataGridViewCellEventArgs args)
        {
            if (args.RowIndex < 0 || args.ColumnIndex != GiftSendColumn || busy) return;
            var player = friendRows.Rows[args.RowIndex].Tag as FriendPlayer;
            if ((FriendView)friendGroup.SelectedIndex == FriendView.Friends && GiftAvailable(player))
                await Perform(() => ConfirmAndSendGifts(new List<FriendPlayer> { player }));
        };
        friendRows.CurrentCellDirtyStateChanged += delegate
        {
            if (friendRows.IsCurrentCellDirty && friendRows.CurrentCell != null && friendRows.CurrentCell.ColumnIndex == GiftSelectionColumn)
                friendRows.CommitEdit(DataGridViewDataErrorContexts.Commit);
        };
        friendRows.CellPainting += delegate(object sender, DataGridViewCellPaintingEventArgs args)
        {
            if (args.RowIndex < 0 || (args.ColumnIndex != GiftSelectionColumn && args.ColumnIndex != GiftSendColumn) ||
                GiftAvailable(friendRows.Rows[args.RowIndex].Tag as FriendPlayer)) return;
            args.PaintBackground(args.ClipBounds, true);
            TextRenderer.DrawText(args.Graphics, "—", LauncherTheme.Body, args.CellBounds, LauncherTheme.Muted,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
            args.Handled = true;
        };
        friendRows.CellValueChanged += delegate { UpdateFriendActionState(); };
        friendRows.SelectionChanged += delegate { UpdateFriendActionState(); };
        var layout = Table(toolbar, friendContent, footer);
        layout.RowStyles[2].Height = 108;
        friendsTab.Controls.Add(layout);
        UpdateFriendActionState();
    }

    private async Task LoadFriends()
    {
        var group = (FriendView)friendGroup.SelectedIndex;
        ConfigureFriendColumns(group);
        UpdateFriendActionState();
        if (group == FriendView.Invites)
        {
            await LoadReferralInvite();
            return;
        }
        FriendPlayer[] entries;
        if (group == FriendView.Search)
        {
            friendRows.Rows.Clear();
            if (searchedFriend.Length == 0) { Note("Digite um nome para buscar."); return; }
            var result = await api.Send<FriendSearch>("GET", "friends/search?search=" + Uri.EscapeDataString(searchedFriend));
            entries = result.players;
        }
        else if (group == FriendView.Incoming)
        {
            entries = await ReadIncomingRequests(false);
            if (entries == null) return;
        }
        else
        {
            var result = await api.Send<FriendList>("GET", "friends");
            entries = group == FriendView.Outgoing ? result.outgoing : result.friends;
        }
        RenderFriends(entries, group);
        Note(friendRows.Rows.Count == 0 ? "Nenhum jogador nesta lista." : "");
    }

    private async Task LoadReferralInvite()
    {
        referralInvite = await api.Send<ReferralInvite>("GET", "friends/referral");
        friendRows.Rows.Clear();
        if (referralInvite == null || string.IsNullOrWhiteSpace(referralInvite.code))
        {
            referralCodeField.Clear();
            referralLinkField.Clear();
            referralPromotion.Text = "Seu convite não está disponível agora. Use Atualizar para tentar novamente.";
            referralSummary.Text = "";
            Note("Nao foi possivel gerar o convite agora. Tente novamente.", true);
            UpdateFriendActionState();
            return;
        }
        referralCodeField.Text = referralInvite.code;
        referralLinkField.Text = referralInvite.inviteLink ?? "";
        referralPromotion.Text = referralInvite.enabled
            ? "Cada cadastro confirmado rende " + referralInvite.reward.ToString("N0") + " Shiny para sua conta."
            : "A campanha de indicação de Shiny está pausada.";
        referralSummary.Text = "Convites confirmados: " + referralInvite.invites.ToString("N0") +
            "  ·  Shiny recebido: " + referralInvite.shinyEarned.ToString("N0");
        Note("Convite carregado. Compartilhe o link ou copie o código.");
        UpdateFriendActionState();
    }

    private void ConfigureFriendColumns(FriendView group)
    {
        var headers = group == FriendView.Invites
            ? new[] { "Convite", "Código", "Cadastros", "Recompensa", "Shiny recebido" }
            : new[] { "Jogador", "Nível", "Presença", "Vínculo", "Presente" };
        for (int i = 0; i < friendRows.Columns.Count && i < headers.Length; i++)
        {
            friendRows.Columns[i].HeaderText = headers[i];
        }
        friendRows.Columns[GiftSelectionColumn].Visible = group == FriendView.Friends;
        friendRows.Columns[GiftSendColumn].Visible = group == FriendView.Friends;
    }

    private void UpdateFriendActionState()
    {
        bool inviteView = (FriendView)friendGroup.SelectedIndex == FriendView.Invites;
        bool giftView = (FriendView)friendGroup.SelectedIndex == FriendView.Friends;
        var player = Selected<FriendPlayer>(friendRows);
        string relation = player == null ? "" : player.relation;
        friendProfileButton.Visible = !inviteView;
        friendProfileButton.Enabled = player != null;
        friendAddButton.Visible = (FriendView)friendGroup.SelectedIndex == FriendView.Search;
        friendAddButton.Enabled = player != null && relation != "friends" && relation != "pending_incoming" && relation != "pending_outgoing";
        friendAcceptButton.Visible = friendDeclineButton.Visible = !inviteView && !giftView && relation == "pending_incoming";
        friendRemoveButton.Visible = !inviteView && (giftView || relation == "friends" || relation == "pending_outgoing");
        friendRemoveButton.Enabled = player != null && (relation == "friends" || relation == "pending_outgoing");
        friendRows.Visible = !inviteView;
        referralPanel.Visible = inviteView;
        bool hasCode = referralInvite != null && !string.IsNullOrWhiteSpace(referralInvite.code);
        copyInviteCodeButton.Enabled = inviteView && hasCode;
        copyInviteLinkButton.Enabled = inviteView && hasCode && !string.IsNullOrWhiteSpace(referralInvite.inviteLink);
        selectGiftsButton.Visible = sendGiftsButton.Visible = sendAllGiftsButton.Visible = giftSelection.Visible = giftView;
        var eligible = EligibleGiftRows();
        int chosen = eligible.Count(row => Equals(row.Cells[GiftSelectionColumn].Value, true));
        selectGiftsButton.Enabled = eligible.Count > 0;
        sendAllGiftsButton.Enabled = eligible.Count > 0;
        selectGiftsButton.Text = chosen > 0 && chosen == eligible.Count ? "Limpar seleção" : "Selecionar todos";
        sendGiftsButton.Enabled = chosen > 0 || (giftView && GiftAvailable(player));
        sendGiftsButton.Text = chosen > 1 ? "Enviar presentes (" + chosen + ")" : "Enviar presente";
        giftSelection.Text = chosen + (chosen == 1 ? " selecionado" : " selecionados") + " · " + eligible.Count +
            (eligible.Count == 1 ? " disponível" : " disponíveis");
    }

    private void RenderFriends(FriendPlayer[] entries, FriendView group)
    {
        referralInvite = null;
        referralCodeField.Clear();
        referralLinkField.Clear();
        referralPromotion.Text = "";
        referralSummary.Text = "";
        string type = group == FriendView.Incoming ? "pending_incoming" :
            group == FriendView.Outgoing ? "pending_outgoing" : "friends";
        friendRows.Rows.Clear();
        foreach (FriendPlayer player in entries ?? new FriendPlayer[0])
        {
            if (group != FriendView.Search) player.relation = type;
            string relation = player.relation == "friends" ? "Amigo" :
                player.relation == "pending_incoming" ? "Pedido recebido" :
                player.relation == "pending_outgoing" ? "Pedido enviado" : "Disponível";
            AddRow(friendRows, player, player.username, player.level > 0 ? player.level.ToString() : "Sem quintal",
                player.online ? "Online" : "Offline", relation, GiftStatus(player));
            var row = friendRows.Rows[friendRows.Rows.Count - 1];
            row.Cells[GiftSelectionColumn].Value = false;
            row.Cells[GiftSelectionColumn].ReadOnly = !GiftAvailable(player);
            row.Cells[4].Style.ForeColor = GiftAvailable(player) ? LauncherTheme.Accent : LauncherTheme.Muted;
            if (player.online) row.Cells[2].Style.ForeColor = LauncherTheme.Accent;
        }
        friendRows.ClearSelection();
        UpdateFriendActionState();
    }

    private async Task ChangeFriend(string action)
    {
        var player = Selected<FriendPlayer>(friendRows);
        if (player == null) { Note("Selecione um jogador na lista.", true); return; }
        string path = action;
        object body = new { userid = player.user_id };
        if (action == "accept" || action == "decline")
        {
            if (player.relation != "pending_incoming" || !player.request_id.HasValue)
            { Note("Selecione um pedido recebido.", true); return; }
            path = "respond";
            body = new { request_id = player.request_id.Value, accept = action == "accept" };
        }
        else if (action == "remove")
        {
            if (player.relation != "friends" && player.relation != "pending_outgoing")
            { Note("Selecione um amigo ou pedido enviado.", true); return; }
            if (!Confirm("Remover o vínculo com " + player.username + "?")) return;
        }
        else if (player.relation == "friends" || player.relation == "pending_incoming" || player.relation == "pending_outgoing")
        { Note("Já existe um vínculo ou pedido para esse jogador.", true); return; }

        await api.Send<object>("POST", "friends/" + path, body);
        if (action == "accept" || action == "decline")
        {
            incomingFriendsRequest++;
            pendingFriendRequests.Remove(player.request_id.Value);
            UpdateIncomingFriendsNotice();
        }
        await LoadFriends();
        Note("Lista de amigos atualizada.");
    }

    private static string GiftStatus(FriendPlayer player)
    {
        if (player.relation != "friends") return "—";
        if (player.gift_ready_at.HasValue && player.gift_ready_at.Value > DateTimeOffset.UtcNow.ToUnixTimeSeconds())
            return "Após " + DateTimeOffset.FromUnixTimeSeconds(player.gift_ready_at.Value).ToLocalTime().ToString("dd/MM HH:mm");
        return "Disponível";
    }

    private async Task SendGift()
    {
        if ((FriendView)friendGroup.SelectedIndex != FriendView.Friends) return;
        var recipients = EligibleGiftRows().Where(row => Equals(row.Cells[GiftSelectionColumn].Value, true))
            .Select(row => (FriendPlayer)row.Tag).ToList();
        var selected = Selected<FriendPlayer>(friendRows);
        if (recipients.Count == 0 && GiftAvailable(selected)) recipients.Add(selected);
        if (recipients.Count == 0) { Note("Selecione amigos com presentes disponíveis.", true); return; }
        await ConfirmAndSendGifts(recipients);
    }

    private async Task SendAllGifts()
    {
        if ((FriendView)friendGroup.SelectedIndex != FriendView.Friends) return;
        var recipients = EligibleGiftRows().Select(row => (FriendPlayer)row.Tag).ToList();
        if (recipients.Count == 0) { Note("Nenhum amigo disponível para receber presentes.", true); return; }
        await ConfirmAndSendGifts(recipients);
    }

    private async Task ConfirmAndSendGifts(List<FriendPlayer> recipients)
    {
        if (!Confirm("Enviar um presente misterioso para " + (recipients.Count == 1 ? recipients[0].username : recipients.Count + " amigos") + "?")) return;
        await SendGiftBatch(recipients);
    }

    private async Task SendGiftBatch(List<FriendPlayer> recipients)
    {
        int sent = 0;
        var failures = new List<string>();
        var requestApi = api;
        foreach (var player in recipients)
        {
            if (!UiActive || requestApi != api) return;
            Note("Enviando presentes… " + sent + " de " + recipients.Count + " confirmados");
            try
            {
                var result = await requestApi.Send<GiftResponse>("POST", "friends/gift", new { userid = player.user_id });
                if (result == null || result.gift_id <= 0) { failures.Add(player.username + ": envio não confirmado"); break; }
                player.gift_ready_at = result.gift_ready_at;
                sent++;
                if (!UiActive || requestApi != api) return;
                var row = friendRows.Rows.Cast<DataGridViewRow>().FirstOrDefault(item => item.Tag == player);
                if (row != null)
                {
                    row.Cells[4].Value = GiftStatus(player);
                    row.Cells[4].Style.ForeColor = LauncherTheme.Muted;
                    row.Cells[GiftSelectionColumn].Value = false;
                    row.Cells[GiftSelectionColumn].ReadOnly = true;
                }
            }
            catch (AccountApiException error)
            {
                if (error.Status == HttpStatusCode.Unauthorized) throw;
                failures.Add(player.username + ": " + error.Message);
                if ((int)error.Status == 429 || (int)error.Status >= 500) break;
            }
            catch (HttpRequestException) { failures.Add(player.username + ": conexão interrompida"); break; }
            catch (TaskCanceledException) { failures.Add(player.username + ": envio não confirmado"); break; }
        }
        if (!UiActive || requestApi != api) return;
        try { await LoadFriends(); }
        catch (AccountApiException error) { if (error.Status == HttpStatusCode.Unauthorized) throw; failures.Add("Atualize a lista para conferir os envios."); }
        catch (HttpRequestException) { failures.Add("Atualize a lista para conferir os envios."); }
        catch (TaskCanceledException) { failures.Add("Atualize a lista para conferir os envios."); }
        string summary = sent + " de " + recipients.Count + " presentes enviados.";
        Note(summary, sent != recipients.Count || failures.Count != 0);
        if (failures.Count != 0) MessageBox.Show(this, summary + "\n\n" + string.Join("\n", failures), "Envio de presentes", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    private static bool GiftAvailable(FriendPlayer player)
    {
        return player != null && player.relation == "friends" &&
            (!player.gift_ready_at.HasValue || player.gift_ready_at.Value <= DateTimeOffset.UtcNow.ToUnixTimeSeconds());
    }

    private List<DataGridViewRow> EligibleGiftRows()
    {
        return friendRows.Rows.Cast<DataGridViewRow>().Where(row => GiftAvailable(row.Tag as FriendPlayer)).ToList();
    }

    private void ToggleGiftSelection()
    {
        var rows = EligibleGiftRows();
        bool select = rows.Any(row => !Equals(row.Cells[GiftSelectionColumn].Value, true));
        foreach (var row in rows) row.Cells[GiftSelectionColumn].Value = select;
        UpdateFriendActionState();
    }

    private async Task CopyInviteCode()
    {
        if ((FriendView)friendGroup.SelectedIndex != FriendView.Invites)
        {
            Note("Abra a aba de convites para copiar o codigo.", true);
            return;
        }
        if (referralInvite == null || string.IsNullOrWhiteSpace(referralInvite.code))
        {
            await LoadReferralInvite();
            if (referralInvite == null || string.IsNullOrWhiteSpace(referralInvite.code)) return;
        }
        try
        {
            Clipboard.SetText(referralInvite.code);
            Note("Codigo de convite copiado.");
        }
        catch (Exception)
        {
            Note("Nao foi possivel copiar o codigo automaticamente.", true);
        }
    }

    private async Task CopyInviteLink()
    {
        if ((FriendView)friendGroup.SelectedIndex != FriendView.Invites)
        {
            Note("Abra a aba de convites para copiar o link.", true);
            return;
        }
        if (referralInvite == null || string.IsNullOrWhiteSpace(referralInvite.inviteLink))
        {
            await LoadReferralInvite();
            if (referralInvite == null || string.IsNullOrWhiteSpace(referralInvite.inviteLink)) return;
        }
        try
        {
            Clipboard.SetText(referralInvite.inviteLink);
            Note("Link de convite copiado.");
        }
        catch (Exception)
        {
            Note("Nao foi possivel copiar o link automaticamente.", true);
        }
    }

    private void BuildModeration()
    {
        var toolbar = Flow(false);
        playerState.Width = 150;
        toolbar.Controls.Add(playerState);
        toolbar.Controls.Add(Caption("Nome, e-mail ou ID"));
        toolbar.Controls.Add(LauncherTheme.Field(modSearch, 205));
        playerState.AccessibleName = "Estado da conta";
        modSearch.AccessibleName = "Buscar conta por nome, e-mail ou ID";
        toolbar.Controls.Add(AsyncButton("Buscar", SearchModerationPlayers));
        toolbar.Controls.Add(AsyncButton("Atualizar", LoadPlayers));
        modSearch.KeyDown += async delegate(object sender, KeyEventArgs args)
        {
            if (args.KeyCode != Keys.Enter) return;
            args.SuppressKeyPress = true;
            await Perform(SearchModerationPlayers);
        };
        playerRows.Columns[0].FillWeight = 165;
        playerRows.Columns[1].FillWeight = 150;
        playerRows.Columns[2].FillWeight = 115;
        playerRows.Columns[3].FillWeight = 75;
        playerRows.Columns[4].FillWeight = 190;
        playerState.SelectedIndexChanged += async delegate
        {
            page = 1;
            if (Moderator && !busy && currentView == modTab && modPlayers.Visible) await Perform(LoadPlayers);
        };
        var actions = Flow(false);
        actions.Margin = Padding.Empty;
        playerBanButton = AsyncButton("Banir conta", ChangeBan);
        playerArchiveButton = AsyncButton("Arquivar conta", ChangeArchive);
        playerProfileButton = AsyncButton("Ver perfil", ViewSelectedModerationProfile);
        playerShinyButton = AsyncButton("Ajustar Shiny", AdjustShiny);
        playerDisconnectGameButton = AsyncButton("Desconectar do jogo", DisconnectPlayerGame);
        roleChangeButton = AsyncButton("Alterar papel", ChangePlayerRole);
        playerArchiveButton.ForeColor = LauncherTheme.Error;
        actions.Controls.AddRange(new Control[] { playerProfileButton, playerShinyButton, roleChangeButton,
            playerDisconnectGameButton, playerBanButton, playerArchiveButton });

        var pagination = Flow(false);
        pagination.Margin = Padding.Empty;
        playerPrevious = AsyncButton("Anterior", async delegate { if (page > 1) { page--; await LoadPlayers(); } });
        playerNext = AsyncButton("Próxima", async delegate { if (page < pages) { page++; await LoadPlayers(); } });
        pagination.Controls.AddRange(new Control[] { playerPrevious, pageLabel, playerNext });
        var footer = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3, Margin = Padding.Empty };
        footer.RowStyles.Add(new RowStyle(SizeType.Absolute, 28));
        footer.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        footer.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        playerActionSummary.Dock = DockStyle.Fill;
        playerActionSummary.Margin = new Padding(6, 5, 4, 0);
        playerActionSummary.AutoEllipsis = true;
        playerActionSummary.Font = LauncherTheme.Strong;
        footer.Controls.Add(playerActionSummary, 0, 0);
        footer.Controls.Add(actions, 0, 1);
        footer.Controls.Add(pagination, 0, 2);
        var layout = Table(toolbar, playerRows, footer);
        layout.RowStyles[2].Height = 132;
        modPlayers.Controls.Add(layout);
        playerRows.SelectionChanged += delegate { UpdatePlayerActions(); };
        UpdatePlayerActions();
        BuildModerationDatabase();
    }

    private bool Moderator { get { return account != null && account.role == "moderator"; } }
    private bool CanManageRoles { get { return Moderator && account.canManageRoles; } }
    private Task SearchModerationPlayers()
    {
        searchedPlayer = modSearch.Text.Trim();
        page = 1;
        return LoadPlayers();
    }

    private async Task LoadPlayers()
    {
        if (!Moderator) return;
        var selected = Selected<ModeratedPlayer>(playerRows);
        playerRows.Rows.Clear();
        playerPrevious.Enabled = playerNext.Enabled = false;
        pageLabel.Text = "";
        string filter = "players?search=" + Uri.EscapeDataString(searchedPlayer)
            + "&status=" + PlayerStatuses[playerState.SelectedIndex] + "&page=";
        var result = await api.Send<PlayersPage>("GET", filter + page);
        pages = Math.Max(1, (int)Math.Ceiling(result.total / (double)result.pageSize));
        if (page > pages)
        {
            page = pages;
            result = await api.Send<PlayersPage>("GET", filter + page);
        }
        foreach (ModeratedPlayer player in result.players ?? new ModeratedPlayer[0])
        {
            string balance = player.credits.HasValue ? player.credits.Value.ToString("N0") : "Sem quintal";
            string playerStatus = player.archived ? (player.banned ? "Arquivada · banida" : "Arquivada")
                : player.banned ? "Banida" : "Ativa";
            AddRow(playerRows, player, player.username + "  #" + player.id, playerStatus, PlayerRoleLabel(player),
                balance + (player.shinyLocked ? " · oculto" : ""),
                string.IsNullOrWhiteSpace(player.email) ? "—" : player.email);
            if (player.banned)
            {
                var cell = playerRows.Rows[playerRows.Rows.Count - 1].Cells[1];
                cell.Style.ForeColor = LauncherTheme.Error;
                cell.ToolTipText = PlayerBanDetails(player);
            }
        }
        playerRows.ClearSelection();
        if (selected != null)
        {
            foreach (DataGridViewRow row in playerRows.Rows)
            {
                if (((ModeratedPlayer)row.Tag).id != selected.id) continue;
                playerRows.CurrentCell = row.Cells[0];
                row.Selected = true;
                break;
            }
        }
        pageLabel.Text = "Página " + page + " de " + pages + " · " + result.total.ToString("N0") + " contas";
        playerPrevious.Enabled = page > 1;
        playerNext.Enabled = page < pages;
        UpdatePlayerActions();
        Note(playerRows.Rows.Count == 0 ? "Nenhum jogador encontrado." : "");
    }

    private static string PlayerRoleLabel(ModeratedPlayer player)
    {
        if (player.roleProtected) return "Gestão de papéis";
        return player.role == "moderator" ? "Moderação" : "Jogador";
    }

    private void UpdatePlayerActions()
    {
        var player = Selected<ModeratedPlayer>(playerRows);
        bool selected = Moderator && player != null;
        bool archived = selected && player.archived;
        bool banned = selected && player.banned;
        bool protectedAccount = selected && (player.banProtected || player.role == "moderator" || player.id == account.id);
        playerActionSummary.Text = !selected ? "Selecione uma conta para gerenciar." : player.username + "  #" + player.id +
            " · " + PlayerRoleLabel(player) + " · " + (archived ? "Arquivada" : banned ? "Banida" : "Ativa") +
            (protectedAccount ? " · Conta protegida" : "");
        playerBanButton.Text = banned ? "Desbanir conta" : "Banir conta";
        playerBanButton.ForeColor = banned ? LauncherTheme.Accent : LauncherTheme.Error;
        playerBanButton.Enabled = selected && !protectedAccount;
        playerArchiveButton.Text = archived ? "Restaurar conta" : "Arquivar conta";
        playerArchiveButton.ForeColor = archived ? LauncherTheme.Accent : LauncherTheme.Error;
        playerArchiveButton.Enabled = selected && !protectedAccount;
        playerProfileButton.Enabled = selected && !archived && !banned;
        playerShinyButton.Enabled = selected && !archived && player.credits.HasValue;
        playerDisconnectGameButton.Enabled = selected && !protectedAccount;
        roleChangeButton.Enabled = selected && CanManageRoles && !archived && !banned && !player.roleProtected && player.id != account.id;
    }

    private static string PlayerBanDetails(ModeratedPlayer player)
    {
        string date = DatabaseDate(player.bannedAt, "Data não registrada");
        string reason = string.IsNullOrWhiteSpace(player.banReason) ? "Motivo não registrado" : player.banReason;
        return date + "\n" + reason;
    }

    private async Task ChangeBan()
    {
        var player = Selected<ModeratedPlayer>(playerRows);
        if (!Moderator || player == null || player.banProtected || player.role == "moderator" || player.id == account.id) return;
        string path = "players/" + player.id + "/ban";
        if (player.banned)
        {
            string result = player.archived ? "A conta continuará arquivada até ser restaurada." : "O jogador poderá entrar novamente.";
            if (!Confirm("Desbanir " + player.username + " (#" + player.id + ")?\n\n" + PlayerBanDetails(player) + "\n\n" + result)) return;
            await api.Send<object>("PATCH", path, new { banned = false });
            await LoadPlayers();
            Note(player.archived ? "Banimento removido. A conta está arquivada." : "Conta desbanida. O acesso foi liberado.");
        }
        else
        {
            string reason = PromptBanReason(player);
            if (reason == null) return;
            await api.Send<object>("PATCH", path, new { banned = true, reason });
            await LoadPlayers();
            Note("Conta banida. Consulte o filtro Banidas para gerenciar o banimento.");
        }
    }

    private async Task DisconnectPlayerGame()
    {
        var player = Selected<ModeratedPlayer>(playerRows);
        if (!Moderator || player == null) { Note("Selecione uma conta.", true); return; }
        if (player.banProtected || player.role == "moderator" || player.id == account.id)
        {
            Note("Contas de moderaÃ§Ã£o e a prÃ³pria conta sÃ£o protegidas.", true);
            return;
        }
        if (!Confirm("Desconectar " + player.username + " (#" + player.id + ") do jogo?\n\n" +
            "O launcher e o painel continuarÃ£o conectados, e a pessoa poderÃ¡ abrir o jogo novamente.")) return;

        var result = await api.Send<GameSessionDisconnectResponse>("POST", "players/" + player.id + "/disconnect-game");
        Note(result != null && result.disconnected
            ? player.username + " foi desconectado do jogo. O launcher e o painel continuam conectados."
            : player.username + " jÃ¡ nÃ£o tinha uma sessÃ£o de jogo ativa. A presenÃ§a foi limpa.");
    }

    private string PromptBanReason(ModeratedPlayer player)
    {
        using (var dialog = new Form { Text = "Banir conta", StartPosition = FormStartPosition.CenterParent,
            ClientSize = new Size(450, 320), FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false,
            BackColor = LauncherTheme.Surface, ForeColor = LauncherTheme.Paper, Font = LauncherTheme.Body })
        {
            var panel = Flow(true);
            panel.Padding = new Padding(14);
            panel.AutoScroll = true;
            var title = Caption(player.username + " (#" + player.id + ")");
            title.Font = LauncherTheme.Strong;
            title.ForeColor = LauncherTheme.Paper;
            var description = Caption("O acesso ao jogo, launcher e painel será bloqueado até o desbanimento. O progresso será preservado.");
            description.MaximumSize = new Size(410, 0);
            var input = new TextBox { AccessibleName = "Motivo do banimento", MaxLength = 300, Multiline = true,
                ScrollBars = ScrollBars.Vertical, Width = 410, Height = 70, BackColor = LauncherTheme.FieldFill, ForeColor = LauncherTheme.Paper };
            var apply = LauncherTheme.Button("Confirmar banimento");
            apply.ForeColor = LauncherTheme.Error;
            apply.DialogResult = DialogResult.OK;
            apply.Enabled = false;
            input.TextChanged += delegate { apply.Enabled = !string.IsNullOrWhiteSpace(input.Text); };
            var cancel = LauncherTheme.Button("Cancelar");
            cancel.DialogResult = DialogResult.Cancel;
            var buttons = Flow(false);
            buttons.Dock = DockStyle.None;
            buttons.AutoSize = true;
            buttons.Controls.AddRange(new Control[] { apply, cancel });
            panel.Controls.AddRange(new Control[] { title, description, Caption("Motivo do banimento"), input, buttons });
            dialog.Controls.Add(panel);
            dialog.CancelButton = cancel;
            LauncherTheme.StyleCaption(dialog.Handle);
            return dialog.ShowDialog(this) == DialogResult.OK ? input.Text.Trim() : null;
        }
    }

    private async Task ChangePlayerRole()
    {
        var player = Selected<ModeratedPlayer>(playerRows);
        if (!CanManageRoles || player == null || player.archived || player.banned)
        {
            Note("Selecione uma conta ativa para alterar o papel.", true);
            return;
        }
        if (player.id == account.id || player.roleProtected)
        {
            Note("O papel desta conta é protegido.", true);
            return;
        }

        string expectedRole = player.role;
        bool grant = expectedRole == "player";
        string role = grant ? "moderator" : "player";
        if (!Confirm((grant ? "Conceder moderação a " : "Retirar a moderação de ") + player.username + "?")) return;

        await api.Send<object>("PATCH", "players/" + player.id + "/role", new { role, expectedRole });
        await LoadPlayers();
        Note(grant ? "Acesso à moderação concedido." : "Acesso à moderação retirado.");
    }

    private async Task ChangeArchive()
    {
        var player = Selected<ModeratedPlayer>(playerRows);
        if (!Moderator || player == null) { Note("Selecione uma conta.", true); return; }
        if (!player.archived && player.role == "moderator") { Note("Contas de moderação são protegidas.", true); return; }
        bool archive = !player.archived;
        string title = archive ? "Arquivar e impedir o acesso de " : "Restaurar a conta de ";
        if (!Confirm(title + player.username + "?")) return;
        string path = "players/" + player.id;
        await api.Send<object>(archive ? "DELETE" : "POST", archive ? path : path + "/restore");
        await LoadPlayers();
        Note(archive ? "Conta arquivada." : player.banned ? "Conta restaurada. O banimento continua ativo." : "Conta restaurada.");
    }

    private async Task AdjustShiny()
    {
        var player = Selected<ModeratedPlayer>(playerRows);
        if (!Moderator || player == null || player.archived || !player.credits.HasValue)
        { Note("Selecione uma conta ativa com quintal.", true); return; }
        int? quantity = PromptShiny(player);
        if (!quantity.HasValue || quantity.Value == 0) return;
        int delta = quantity.Value;
        string key = player.id + "/" + delta;
        Guid operation;
        if (!pendingShiny.TryGetValue(key, out operation))
        {
            operation = Guid.NewGuid();
            pendingShiny[key] = operation;
        }
        await api.Send<object>("PATCH", "players/" + player.id + "/shiny", new { delta, operationId = operation.ToString() });
        pendingShiny.Remove(key);
        await LoadPlayers();
        Note("Shiny atualizado.");
    }

    private int? PromptShiny(ModeratedPlayer player)
    {
        using (var dialog = new Form { Text = "Ajustar Shiny", StartPosition = FormStartPosition.CenterParent,
            ClientSize = new Size(410, 148), FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false,
            BackColor = LauncherTheme.Surface, ForeColor = LauncherTheme.Paper, Font = LauncherTheme.Body })
        {
            var panel = Flow(true);
            var input = new NumericUpDown { Minimum = -player.credits.Value, Maximum = int.MaxValue - player.credits.Value,
                Width = 180, BackColor = LauncherTheme.FieldFill, ForeColor = LauncherTheme.Paper };
            var apply = LauncherTheme.Button("Aplicar");
            apply.DialogResult = DialogResult.OK;
            LauncherTheme.Primary(apply);
            var cancel = LauncherTheme.Button("Cancelar");
            cancel.DialogResult = DialogResult.Cancel;
            var controls = Flow(false);
            controls.Dock = DockStyle.None;
            controls.AutoSize = true;
            controls.Controls.Add(apply);
            controls.Controls.Add(cancel);
            panel.Controls.Add(Caption(player.username + " · informe um valor positivo ou negativo."));
            panel.Controls.Add(input);
            panel.Controls.Add(controls);
            dialog.Controls.Add(panel);
            dialog.AcceptButton = apply;
            dialog.CancelButton = cancel;
            LauncherTheme.StyleCaption(dialog.Handle);
            return dialog.ShowDialog(this) == DialogResult.OK ? (int?)input.Value : null;
        }
    }

    private async Task Play()
    {
        if (account == null) return;
        if (flash != null && !flash.HasExited)
        {
            Note("Já existe uma janela do jogo aberta. Feche-a antes de iniciar outra sessão.");
            return;
        }
        if (await UpdateLauncher() || !UiActive) return;
        if (flash != null) { flash.Dispose(); flash = null; }
        if (activeHandoff != null) { activeHandoff.Dispose(); activeHandoff = null; }
        string player = Path.Combine(directory, "FlashPlayer.exe");
        string movie = Path.Combine(directory, "QuintalDosMonstros.swf");
        if (!File.Exists(player) || !File.Exists(movie))
        {
            Note("O Flash Player ou o arquivo do jogo está ausente. Execute o instalador novamente.", true);
            return;
        }

        FlashHandoff handoff = null;
        bool delivered = false;
        try
        {
            handoff = new FlashHandoff(movie, invite => ShowFriendsFromFlash(handoff, invite));
            activeHandoff = handoff;
            Note("Preparando a sessão do jogo…");
            byte[] session = await api.CreateGameSession(account.id);
            try
            {
                if (!UiActive) return;
                flash = Process.Start(new ProcessStartInfo
                {
                    FileName = player, Arguments = "\"" + handoff.MovieUrl + "\"", WorkingDirectory = directory,
                    UseShellExecute = false, CreateNoWindow = true
                });
                flash.Exited += delegate { handoff.Dispose(); };
                flash.EnableRaisingEvents = true;
                delivered = await handoff.Deliver(session);
                if (UiActive)
                {
                    Note(delivered ? "Sessão enviada ao Flash. O jogo está carregando." :
                        "O Flash não recebeu a sessão. Feche a janela do jogo e tente novamente.", !delivered);
                }
            }
            finally { Array.Clear(session, 0, session.Length); }
        }
        catch (System.ComponentModel.Win32Exception error) { Note("Não foi possível abrir o Flash Player: " + error.Message, true); }
        catch (InvalidDataException error) { Note(error.Message, true); }
        finally
        {
            if (!delivered && handoff != null)
            {
                handoff.Dispose();
                activeHandoff = null;
            }
        }
    }

    private async Task ShowStartupUpdate()
    {
        if (currentView != null) currentView.Visible = false;
        startupUpdate.Visible = true;
        startupUpdate.BringToFront();
        try { await UpdateLauncher(); }
        finally
        {
            if (UiActive)
            {
                startupUpdate.Visible = false;
                if (currentView != null) currentView.Visible = true;
            }
        }
    }

    private async Task<bool> UpdateLauncher()
    {
        bool found = false;
        bool installed = await LauncherUpdater.CheckAndInstall(version =>
        {
            found = true;
            if (!UiActive) return;
            if (startupUpdate.Visible)
            {
                startupUpdateTitle.Text = "Atualizando o launcher…";
                startupUpdateDetail.Text = "Baixando e instalando a versão " + version + ".";
            }
            Note("Atualizando o launcher " + version + "…");
        }, closing.Token, () =>
        {
            if (UiActive) Note("Não foi possível consultar atualizações. Tente novamente ao abrir o launcher.", true);
        });
        if (UiActive)
        {
            if (installed) Close();
            else if (found) Note("A atualização falhou. A versão instalada continua disponível.", true);
        }
        return installed;
    }

    private void ShowFriendsFromFlash(FlashHandoff handoff, bool invite)
    {
        try
        {
            BeginInvoke(new Action(async () =>
            {
                if (!UiActive || account == null || activeHandoff != handoff) return;
                if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Maximized;
                Activate();
                var view = invite ? FriendView.Invites : FriendView.Friends;
                if (busy)
                {
                    queuedFriendsView = view;
                    return;
                }
                await Perform(() => OpenFriendsView(view));
            }));
        }
        catch (InvalidOperationException) { }
    }

    private async Task OpenFriendsView(FriendView view)
    {
        if (account == null) return;
        ShowView(friendsTab, view == FriendView.Invites ? invitesNav : friendsNav);
        friendGroup.SelectedIndex = (int)view;
        if (view == FriendView.Search)
        {
            searchedFriend = "";
            friendSearch.Clear();
            BeginInvoke(new Action(() =>
            {
                if (UiActive && currentView == friendsTab && (FriendView)friendGroup.SelectedIndex == FriendView.Search)
                    friendSearch.Focus();
            }));
        }
        await LoadFriends();
    }

    private void OpenSite(string section)
    {
        try { Process.Start(new ProcessStartInfo(new Uri(AccountApi.Server, "painel/#" + section).AbsoluteUri) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception) { Note("Não foi possível abrir o navegador.", true); }
    }

    private async Task Perform(Func<Task> action)
    {
        if (busy || !UiActive) return;
        busy = true;
        playButton.Enabled = registrationPanel.Enabled = false;
        SetNavigationEnabled(false);
        loginPanel.Enabled = signedInPanel.Enabled = friendsTab.Enabled = modTab.Enabled = false;
        accountTab.Enabled = false;
        UseWaitCursor = true;
        try { await action(); }
        catch (AccountApiException error)
        {
            if (!UiActive) return;
            if (error.Status == HttpStatusCode.Unauthorized && account != null) SetAccount(null);
            Note(error.Message, true);
        }
        catch (HttpRequestException) { Note("Não foi possível conectar ao servidor.", true); }
        catch (TaskCanceledException) { Note("O servidor demorou para responder. Tente novamente.", true); }
        catch (Exception error)
        {
            if (UiActive)
            {
                LauncherDiagnostics.Record(error);
                Note("Não foi possível concluir a operação no painel.", true);
            }
        }
        finally
        {
            if (UiActive)
            {
                playButton.Enabled = registrationPanel.Enabled = true;
                SetNavigationEnabled(true);
                loginPanel.Enabled = signedInPanel.Enabled = friendsTab.Enabled = modTab.Enabled = true;
                accountTab.Enabled = true;
                UseWaitCursor = false;
            }
            busy = false;
        }
        if (queuedFriendsView.HasValue && account != null && UiActive)
        {
            var view = queuedFriendsView.Value;
            queuedFriendsView = null;
            await Perform(() => OpenFriendsView(view));
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (e.Cancel || shuttingDown) return;
        shuttingDown = true;
        StopChat();
        closing.Cancel();
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        StopChat();
        closing.Cancel();
        closing.Dispose();
        if (activeHandoff != null) activeHandoff.Dispose();
        overviewTimer.Dispose();
        infrastructureTimer.Dispose();
        DisposeCarousel();
        publicHomeApi.Dispose();
        incomingFriendsTimer.Dispose();
        navigationTips.Dispose();
        CancelRankingPreview();
        rankingProfileTip.Dispose();
        api.Dispose();
        if (flash != null) flash.Dispose();
        base.OnFormClosed(e);
    }

    private void Note(string message, bool error = false)
    {
        if (!UiActive) return;
        if (InvokeRequired)
        {
            try { BeginInvoke(new Action(() => Note(message, error))); }
            catch (InvalidOperationException) { /* The window closed before the notification could be posted. */ }
            return;
        }
        bool onHome = currentView == home && !startupUpdate.Visible;
        bool showOnCard = onHome && message.Length != 0;
        Color tone = error ? LauncherTheme.Error : LauncherTheme.Muted;
        status.ForeColor = tone;
        status.Text = onHome ? "" : message;
        accessFeedback.ForeColor = tone;
        accessFeedback.Text = onHome ? message : "";
        if (showOnCard)
        {
            FlowLayoutPanel active = account != null ? signedInPanel : registrationPanel.Visible ? registrationPanel : loginPanel;
            if (accessFeedback.Parent != active) active.Controls.Add(accessFeedback);
        }
        accessFeedback.Visible = showOnCard;
    }

    private bool Confirm(string message)
    {
        return MessageBox.Show(this, message, Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question,
            MessageBoxDefaultButton.Button2) == DialogResult.Yes;
    }

    private Button AsyncButton(string label, Func<Task> action)
    {
        var button = LauncherTheme.Button(label);
        button.Click += async delegate { await Perform(action); };
        return button;
    }

    private static Button Button(string label, Action action)
    {
        var button = LauncherTheme.Button(label);
        button.Click += delegate { action(); };
        return button;
    }

    private static Label Caption(string text)
    {
        return new Label { Text = text, AutoSize = true, ForeColor = LauncherTheme.Muted,
            Font = LauncherTheme.Small, Margin = new Padding(0, 10, 8, 6) };
    }

    private static FlowLayoutPanel Flow(bool vertical)
    {
        return new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false, Padding = new Padding(6),
            FlowDirection = vertical ? FlowDirection.TopDown : FlowDirection.LeftToRight };
    }

    private static ComboBox Choices(params string[] items)
    {
        var combo = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 135 };
        LauncherTheme.StyleChoices(combo);
        combo.Items.AddRange(items);
        combo.SelectedIndex = 0;
        return combo;
    }

    private static void AddRow(DataGridView list, object item, params string[] values)
    {
        int index = list.Rows.Add(values);
        list.Rows[index].Tag = item;
    }

    private static T Selected<T>(DataGridView list) where T : class
    {
        return list.SelectedRows.Count == 1 ? list.SelectedRows[0].Tag as T : null;
    }

    private static TableLayoutPanel Table(Control toolbar, Control list, Control actions)
    {
        var panel = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3,
            BackColor = LauncherTheme.Surface, Padding = new Padding(12) };
        panel.RowStyles.Add(new RowStyle(SizeType.Absolute, 54));
        panel.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        panel.RowStyles.Add(new RowStyle(SizeType.Absolute, 54));
        panel.Controls.Add(toolbar, 0, 0);
        panel.Controls.Add(list, 0, 1);
        panel.Controls.Add(actions, 0, 2);
        return panel;
    }
}
