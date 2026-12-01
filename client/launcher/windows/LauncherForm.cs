using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Http;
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
    private readonly ComboBox language = Choices(Languages);
    private readonly Panel friendsTab = new Panel { Dock = DockStyle.Fill };
    private readonly Panel modTab = new Panel { Dock = DockStyle.Fill };
    private readonly FlowLayoutPanel loginPanel = Flow(true);
    private readonly FlowLayoutPanel signedInPanel = Flow(true);
    private readonly Label identity = Caption("");
    private readonly ComboBox friendGroup = Choices("Amigos", "Recebidos", "Enviados", "Busca");
    private readonly TextBox friendSearch = new TextBox { Width = 205, MaxLength = 30 };
    private readonly DataGridView friendRows = LauncherTheme.PlayerList("Jogador", "Nível", "Presença", "Vínculo", "Presente");
    private readonly TextBox modSearch = new TextBox { Width = 205, MaxLength = 40 };
    private readonly ComboBox playerState = Choices("Ativas", "Arquivadas");
    private readonly DataGridView playerRows = LauncherTheme.PlayerList("Jogador", "Conta", "Shiny");
    private readonly Label pageLabel = Caption("");
    private readonly Dictionary<string, Guid> pendingShiny = new Dictionary<string, Guid>();
    private AccountApi api = new AccountApi();
    private Button signInButton;
    private Button roleChangeButton;
    private PlayerAccount account;
    private Process flash;
    private FlashHandoff activeHandoff;
    private bool busy;
    private string searchedFriend = "";
    private string searchedPlayer = "";
    private int page = 1;
    private int pages = 1;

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
        BuildFriends();
        BuildModeration();
        BuildCommunity();
        BuildShell();
        SetAccount(null);
        Note("");
    }

    private void BuildLogin()
    {
        loginPanel.Padding = Padding.Empty;
        loginPanel.AutoScroll = true;
        loginPanel.Controls.Add(CardTitle("Sua conta"));
        loginPanel.Controls.Add(CardCopy("Entre para gerenciar seu perfil e suas amizades."));
        loginPanel.Controls.Add(Caption("E-mail"));
        loginPanel.Controls.Add(LauncherTheme.Field(email, 258));
        loginPanel.Controls.Add(Caption("Senha"));
        loginPanel.Controls.Add(LauncherTheme.Field(password, 258));
        signInButton = AsyncButton("Entrar", SignIn);
        LauncherTheme.Primary(signInButton);
        CardButton(signInButton, new Padding(0, 18, 0, 8));
        loginPanel.Controls.Add(signInButton);
        var register = Button("Criar conta", () => ShowRegistration(true));
        CardButton(register, new Padding(0, 0, 0, 4));
        loginPanel.Controls.Add(register);
        var reset = Button("Esqueci minha senha", () => OpenSite("senha"));
        CardButton(reset, Padding.Empty);
        LauncherTheme.Link(reset);
        loginPanel.Controls.Add(reset);
    }

    private async Task SignIn()
    {
        if (string.IsNullOrWhiteSpace(email.Text) || string.IsNullOrEmpty(password.Text))
        {
            Note("Informe o e-mail e a senha.", true);
            return;
        }
        try
        {
            var result = await api.Send<AuthResponse>("POST", "login", new { email = email.Text.Trim(), password = password.Text });
            if (result == null || result.user == null) throw new InvalidOperationException("O servidor não devolveu a conta.");
            SetAccount(result.user);
            Note("Sessão iniciada no painel.");
        }
        finally { password.Clear(); }
    }

    private void BuildAccount()
    {
        signedInPanel.Padding = Padding.Empty;
        signedInPanel.AutoScroll = true;
        signedInPanel.Controls.Add(CardTitle("Sua conta"));
        identity.Font = LauncherTheme.Heading;
        identity.ForeColor = LauncherTheme.Accent;
        identity.MaximumSize = new Size(258, 0);
        signedInPanel.Controls.Add(identity);
        signedInPanel.Controls.Add(Caption("Idioma do jogo"));
        language.Width = 258;
        language.AccessibleName = "Idioma do jogo";
        signedInPanel.Controls.Add(language);
        var save = AsyncButton("Salvar idioma", async delegate
        {
            var result = await api.Send<AuthResponse>("PATCH", "preferences", new { language = (string)language.SelectedItem });
            account = result.user;
            Note("Preferência de idioma salva na conta.");
        });
        CardButton(save, new Padding(0, 14, 0, 8));
        signedInPanel.Controls.Add(save);
    }

    private async Task SignOut()
    {
        bool gameOpen = flash != null && !flash.HasExited;
        if (gameOpen && !Confirm("Sair encerra a sessão no Flash. Salve o quintal antes de continuar. Sair da conta?")) return;

        await api.Send<object>("POST", "logout");
        SetAccount(null);
        if (gameOpen && !flash.HasExited) flash.CloseMainWindow();
        Note("Você saiu da conta.");
    }

    private void SetAccount(PlayerAccount user)
    {
        account = user;
        ShowRegistration(false);
        signedInPanel.Visible = user != null;
        playButton.Visible = user != null;
        SetNavigationVisibility(user != null);
        roleChangeButton.Visible = CanManageRoles;
        ShowView(home, homeNav);
        if (user == null)
        {
            api.Dispose();
            api = new AccountApi();
            pendingShiny.Clear();
            friendRows.Rows.Clear();
            playerRows.Rows.Clear();
            friendSearch.Clear();
            modSearch.Clear();
            searchedFriend = "";
            searchedPlayer = "";
            friendGroup.SelectedIndex = 0;
            playerState.SelectedIndex = 0;
            page = 1;
            pages = 1;
            return;
        }
        bool moderator = user.role == "moderator";
        identity.Text = user.username + (moderator ? "  ·  Moderação" : "  ·  Jogador");
        language.SelectedItem = user.language;
        if (language.SelectedIndex < 0) language.SelectedIndex = 0;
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
            friendGroup.SelectedIndex = 3;
            await LoadFriends();
        }));
        toolbar.Controls.Add(AsyncButton("Atualizar", LoadFriends));
        friendGroup.SelectedIndexChanged += async delegate { if (account != null && !busy) await Perform(LoadFriends); };

        var actions = Flow(false);
        actions.Controls.Add(AsyncButton("Adicionar", () => ChangeFriend("request")));
        actions.Controls.Add(AsyncButton("Aceitar", () => ChangeFriend("accept")));
        actions.Controls.Add(AsyncButton("Recusar", () => ChangeFriend("decline")));
        actions.Controls.Add(AsyncButton("Remover / cancelar", () => ChangeFriend("remove")));
        actions.Controls.Add(AsyncButton("Enviar presente", SendGift));
        friendsTab.Controls.Add(Table(toolbar, friendRows, actions));
    }

    private async Task LoadFriends()
    {
        int group = friendGroup.SelectedIndex;
        FriendPlayer[] entries;
        string type = "";
        if (group == 3)
        {
            friendRows.Rows.Clear();
            if (searchedFriend.Length == 0) { Note("Digite um nome para buscar."); return; }
            var result = await api.Send<FriendSearch>("GET", "friends/search?search=" + Uri.EscapeDataString(searchedFriend));
            entries = result.players;
        }
        else
        {
            var result = await api.Send<FriendList>("GET", "friends");
            entries = group == 1 ? result.incoming : group == 2 ? result.outgoing : result.friends;
            type = group == 1 ? "pending_incoming" : group == 2 ? "pending_outgoing" : "friends";
        }
        friendRows.Rows.Clear();
        foreach (FriendPlayer player in entries ?? new FriendPlayer[0])
        {
            if (group != 3) player.relation = type;
            string relation = player.relation == "friends" ? "Amigo" :
                player.relation == "pending_incoming" ? "Pedido recebido" :
                player.relation == "pending_outgoing" ? "Pedido enviado" : "Disponível";
            AddRow(friendRows, player, player.username, player.level > 0 ? player.level.ToString() : "Sem quintal",
                player.online ? "Online" : "Offline", relation, GiftStatus(player));
        }
        friendRows.ClearSelection();
        Note(friendRows.Rows.Count == 0 ? "Nenhum jogador nesta lista." : "");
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
        var player = Selected<FriendPlayer>(friendRows);
        if (friendGroup.SelectedIndex != 0 || player == null)
        {
            Note("Selecione um jogador na lista de amizades aceitas.", true);
            return;
        }
        if (player.gift_ready_at.HasValue && player.gift_ready_at.Value > DateTimeOffset.UtcNow.ToUnixTimeSeconds())
        {
            Note("O próximo presente para " + player.username + " fica disponível " + GiftStatus(player).ToLowerInvariant() + ".", true);
            return;
        }
        if (!Confirm("Enviar um presente misterioso para " + player.username + "?")) return;

        var row = friendRows.SelectedRows[0];
        var result = await api.Send<GiftResponse>("POST", "friends/gift", new { userid = player.user_id });
        if (result == null || result.gift_id <= 0)
        {
            Note("O servidor não confirmou o envio. Atualize a lista antes de tentar novamente.", true);
            return;
        }
        player.gift_ready_at = result.gift_ready_at;
        row.Cells[4].Value = GiftStatus(player);
        Note("Presente enviado. Ele aparece quando " + player.username + " carregar o quintal principal.");
    }

    private void BuildModeration()
    {
        var toolbar = Flow(false);
        toolbar.Controls.Add(playerState);
        toolbar.Controls.Add(LauncherTheme.Field(modSearch, 228));
        playerState.AccessibleName = "Estado da conta";
        modSearch.AccessibleName = "Filtrar contas pelo nome";
        toolbar.Controls.Add(AsyncButton("Filtrar", async delegate
        {
            searchedPlayer = modSearch.Text.Trim();
            page = 1;
            await LoadPlayers();
        }));
        playerState.SelectedIndexChanged += async delegate
        {
            page = 1;
            if (account != null && !busy && currentView == modTab) await Perform(LoadPlayers);
        };
        var actions = Flow(false);
        actions.Controls.Add(AsyncButton("Anterior", async delegate { if (page > 1) { page--; await LoadPlayers(); } }));
        actions.Controls.Add(pageLabel);
        actions.Controls.Add(AsyncButton("Próxima", async delegate { if (page < pages) { page++; await LoadPlayers(); } }));
        actions.Controls.Add(AsyncButton("Ajustar Shiny", AdjustShiny));
        actions.Controls.Add(AsyncButton("Arquivar / restaurar", ChangeArchive));
        roleChangeButton = AsyncButton("Alterar papel", ChangePlayerRole);
        actions.Controls.Add(roleChangeButton);
        modTab.Controls.Add(Table(toolbar, playerRows, actions));
    }

    private bool Moderator { get { return account != null && account.role == "moderator"; } }
    private bool CanManageRoles { get { return Moderator && account.canManageRoles; } }
    private bool ViewingArchived { get { return playerState.SelectedIndex == 1; } }

    private async Task LoadPlayers()
    {
        if (!Moderator) return;
        string filter = "players?search=" + Uri.EscapeDataString(searchedPlayer)
            + "&status=" + (ViewingArchived ? "archived" : "active") + "&page=";
        var result = await api.Send<PlayersPage>("GET", filter + page);
        pages = Math.Max(1, (int)Math.Ceiling(result.total / (double)result.pageSize));
        if (page > pages)
        {
            page = pages;
            result = await api.Send<PlayersPage>("GET", filter + page);
        }
        playerRows.Rows.Clear();
        foreach (ModeratedPlayer player in result.players ?? new ModeratedPlayer[0])
        {
            string balance = player.credits.HasValue ? player.credits.Value.ToString("N0") : "Sem quintal";
            AddRow(playerRows, player, player.username + "  #" + player.id, PlayerRoleLabel(player),
                balance + (player.shinyLocked ? " · oculto" : ""));
        }
        playerRows.ClearSelection();
        pageLabel.Text = page + " de " + pages;
        Note(playerRows.Rows.Count == 0 ? "Nenhum jogador encontrado." : "");
    }

    private static string PlayerRoleLabel(ModeratedPlayer player)
    {
        if (player.roleProtected) return "Gestão de papéis";
        if (player.banned) return "Banida";
        return player.role == "moderator" ? "Moderação" : "Jogador";
    }

    private async Task ChangePlayerRole()
    {
        var player = Selected<ModeratedPlayer>(playerRows);
        if (!CanManageRoles || ViewingArchived || player == null || player.banned)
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

        var row = playerRows.SelectedRows[0];
        await api.Send<object>("PATCH", "players/" + player.id + "/role", new { role, expectedRole });
        player.role = role;
        row.Cells[1].Value = PlayerRoleLabel(player);
        Note(grant ? "Acesso à moderação concedido." : "Acesso à moderação retirado.");
    }

    private async Task ChangeArchive()
    {
        var player = Selected<ModeratedPlayer>(playerRows);
        if (!Moderator || player == null) { Note("Selecione uma conta.", true); return; }
        if (!ViewingArchived && player.role == "moderator") { Note("Contas de moderação são protegidas.", true); return; }
        bool archive = !ViewingArchived;
        string title = archive ? "Arquivar e impedir o acesso de " : "Restaurar a conta de ";
        if (!Confirm(title + player.username + "?")) return;
        string path = "players/" + player.id;
        await api.Send<object>(archive ? "DELETE" : "POST", archive ? path : path + "/restore");
        await LoadPlayers();
        Note(archive ? "Conta arquivada." : "Conta restaurada.");
    }

    private async Task AdjustShiny()
    {
        var player = Selected<ModeratedPlayer>(playerRows);
        if (!Moderator || ViewingArchived || player == null || !player.credits.HasValue)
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
        if (flash != null) { flash.Dispose(); flash = null; }
        string player = Path.Combine(directory, "FlashPlayer.exe");
        string movie = Path.Combine(directory, "QuintalDosMonstros.swf");
        if (!File.Exists(player) || !File.Exists(movie))
        {
            Note("O Flash Player ou o arquivo do jogo está ausente. Execute o instalador novamente.", true);
            return;
        }

        try
        {
            using (var handoff = new FlashHandoff(movie))
            {
                activeHandoff = handoff;
                Note("Preparando a sessão do jogo…");
                byte[] session = await api.CreateGameSession(account.id);
                try
                {
                    if (IsDisposed) return;
                    flash = Process.Start(new ProcessStartInfo
                    {
                        FileName = player, Arguments = "\"" + handoff.MovieUrl + "\"", WorkingDirectory = directory,
                        UseShellExecute = false, CreateNoWindow = true
                    });
                    flash.Exited += delegate { handoff.Dispose(); };
                    flash.EnableRaisingEvents = true;
                    bool delivered = await handoff.Deliver(session);
                    if (!IsDisposed)
                    {
                        Note(delivered ? "Sessão enviada ao Flash. O jogo está carregando." :
                            "O Flash não recebeu a sessão. Feche a janela do jogo e tente novamente.", !delivered);
                    }
                }
                finally { Array.Clear(session, 0, session.Length); }
            }
        }
        catch (System.ComponentModel.Win32Exception error) { Note("Não foi possível abrir o Flash Player: " + error.Message, true); }
        catch (InvalidDataException error) { Note(error.Message, true); }
        finally { activeHandoff = null; }
    }

    private void OpenSite(string section)
    {
        try { Process.Start(new ProcessStartInfo(new Uri(AccountApi.Server, "play/#" + section).AbsoluteUri) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception) { Note("Não foi possível abrir o navegador.", true); }
    }

    private async Task Perform(Func<Task> action)
    {
        if (busy) return;
        busy = true;
        playButton.Enabled = registrationPanel.Enabled = false;
        SetNavigationEnabled(false);
        loginPanel.Enabled = signedInPanel.Enabled = friendsTab.Enabled = modTab.Enabled = false;
        UseWaitCursor = true;
        try { await action(); }
        catch (AccountApiException error)
        {
            if (error.Status == HttpStatusCode.Unauthorized && account != null) SetAccount(null);
            Note(error.Message, true);
        }
        catch (HttpRequestException) { Note("Não foi possível conectar ao servidor.", true); }
        catch (TaskCanceledException) { Note("O servidor demorou para responder. Tente novamente.", true); }
        catch (Exception) { Note("Não foi possível concluir a operação no painel.", true); }
        finally
        {
            if (!IsDisposed)
            {
                playButton.Enabled = registrationPanel.Enabled = true;
                SetNavigationEnabled(true);
                loginPanel.Enabled = signedInPanel.Enabled = friendsTab.Enabled = modTab.Enabled = true;
                UseWaitCursor = false;
            }
            busy = false;
        }
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        if (activeHandoff != null) activeHandoff.Dispose();
        overviewTimer.Dispose();
        api.Dispose();
        if (flash != null) flash.Dispose();
        base.OnFormClosed(e);
    }

    private void Note(string message, bool error = false)
    {
        status.ForeColor = error ? LauncherTheme.Error : LauncherTheme.Muted;
        status.Text = message;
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
