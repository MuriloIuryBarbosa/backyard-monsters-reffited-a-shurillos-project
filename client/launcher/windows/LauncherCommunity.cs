using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using CancellationTokenSource = System.Threading.CancellationTokenSource;

internal sealed partial class LauncherForm
{
    private readonly Panel rankingTab = new Panel { Dock = DockStyle.Fill };
    private readonly Panel newsTab = new Panel { Dock = DockStyle.Fill };
    private enum RankingCategory { Level, Stolen, Lost, Alliances, Outposts }
    private readonly Label serverStatus = Caption("Status do servidor: atualizando…");
    private readonly DataGridView rankedPlayers = LauncherTheme.PlayerList("Posição", "Jogador", "Mapa", "Nível", "Ataques");
    private readonly Label rankPageLabel = Caption("");
    private readonly Label rankRule = Caption("");
    private readonly LinkLabel serverCounters = new LinkLabel
    {
        Dock = DockStyle.Right, Width = 275, TextAlign = ContentAlignment.MiddleRight, AutoEllipsis = true,
        ForeColor = LauncherTheme.Accent, LinkColor = LauncherTheme.Accent, ActiveLinkColor = LauncherTheme.Paper,
        LinkBehavior = LinkBehavior.AlwaysUnderline, Font = LauncherTheme.Strong, LinkArea = new LinkArea(0, 0),
        AccessibleName = "Contas cadastradas e online", Text = "Atualizando contadores…",
    };
    private readonly Timer overviewTimer = new Timer { Interval = 30000 };
    private readonly Panel newsReader = new Panel { Dock = DockStyle.Fill, BackColor = LauncherTheme.Surface, Padding = new Padding(18) };
    private readonly RichTextBox newsArticles = new RichTextBox
    {
        Dock = DockStyle.Fill, ReadOnly = true, HideSelection = true, DetectUrls = false,
        BorderStyle = BorderStyle.None, BackColor = LauncherTheme.FieldFill, ForeColor = LauncherTheme.Paper,
        Font = LauncherTheme.Body, ScrollBars = RichTextBoxScrollBars.Vertical,
    };
    private Button rankingNav, newsNav, logoffButton, rankPrevious, rankNext;
    private Button[] rankCategories;
    private RankingCategory rankingCategory;
    private int rankingPage = 1;
    private bool fetchingOverview;
    private ServerOverview lastOverview;
    private AccountApi refreshingNews;
    private long newsRequest;
    private NewsArticle[] renderedNews;
    private readonly ToolTip rankingProfileTip = new ToolTip { OwnerDraw = true, AutoPopDelay = 15000 };
    private readonly Dictionary<int, LauncherPlayerProfile> rankingProfiles = new Dictionary<int, LauncherPlayerProfile>();
    private CancellationTokenSource rankingPreviewRequest;
    private int rankingPreviewRow = -1;
    private string rankingPreviewText = "";
    private const TextFormatFlags RankingTipTextFlags = TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix;

    private void BuildCommunity()
    {
        var toolbar = Flow(false);
        toolbar.WrapContents = true;
        toolbar.AutoScroll = true;
        rankCategories = new[] {
            AsyncButton("Por nível", () => LoadRankingCategory(RankingCategory.Level, 1)),
            AsyncButton("Maior ladrão", () => LoadRankingCategory(RankingCategory.Stolen, 1)),
            AsyncButton("Maior vítima", () => LoadRankingCategory(RankingCategory.Lost, 1)),
            AsyncButton("Alianças", () => LoadRankingCategory(RankingCategory.Alliances, 1)),
            AsyncButton("Postos mapa 2", () => LoadRankingCategory(RankingCategory.Outposts, 1)),
        };
        toolbar.Controls.AddRange(rankCategories);
        toolbar.Controls.Add(AsyncButton("Atualizar", () => LoadRanking(rankingPage)));
        toolbar.Controls.Add(AsyncButton("Ver perfil", ViewSelectedRankingProfile));
        var pagination = Flow(false);
        rankPrevious = AsyncButton("Anterior", () => LoadRanking(rankingPage - 1));
        rankNext = AsyncButton("Próxima", () => LoadRanking(rankingPage + 1));
        rankedPlayers.Columns[0].FillWeight = 55;
        rankedPlayers.Columns[1].FillWeight = 185;
        rankedPlayers.Columns[2].FillWeight = 95;
        rankedPlayers.Columns[3].FillWeight = 140;
        rankedPlayers.Columns[4].FillWeight = 107;
        rankedPlayers.Columns[1].DefaultCellStyle.ForeColor = LauncherTheme.Accent;
        rankedPlayers.Columns[1].DefaultCellStyle.SelectionForeColor = LauncherTheme.Accent;
        rankedPlayers.Columns[2].DefaultCellStyle.Alignment = DataGridViewContentAlignment.MiddleCenter;
        rankedPlayers.Columns[3].DefaultCellStyle.Alignment = DataGridViewContentAlignment.MiddleRight;
        rankedPlayers.Columns[4].DefaultCellStyle.Alignment = DataGridViewContentAlignment.MiddleRight;
        BuildRankingProfilePreview();
        ResetCommunity();
        pagination.Controls.Add(rankPrevious);
        pagination.Controls.Add(rankPageLabel);
        pagination.Controls.Add(rankNext);
        pagination.Controls.Add(rankRule);
        var rankingLayout = Table(toolbar, rankedPlayers, pagination);
        rankingLayout.RowStyles[0].Height = 100;
        rankingTab.Controls.Add(rankingLayout);

        var newsToolbar = Flow(false);
        newsToolbar.Dock = DockStyle.Top;
        newsToolbar.Height = 54;
        newsToolbar.Controls.Add(AsyncButton("Atualizar notícias", LoadNews));
        manageNewsButton = AsyncButton("Gerenciar publicações", () => OpenNewsManagement(1));
        newsToolbar.Controls.Add(manageNewsButton);
        newsReader.Controls.Add(newsArticles);
        newsReader.Controls.Add(newsToolbar);
        newsTab.Controls.Add(newsReader);
        BuildNewsManagement();

        overviewTimer.Tick += RefreshOverview;
        overviewTimer.Tick += RefreshOpenNews;
        serverCounters.LinkClicked += async delegate { await Perform(ShowOnlinePlayers); };
    }

    private Task LoadRanking(int pageNumber)
    {
        return LoadRankingCategory(rankingCategory, pageNumber);
    }

    private async Task LoadRankingCategory(RankingCategory category, int pageNumber)
    {
        CancelRankingPreview();
        rankingProfiles.Clear();
        var requestApi = api;
        string filter = category == RankingCategory.Stolen ? "stolen" : category == RankingCategory.Lost ? "lost" :
            category == RankingCategory.Alliances ? "alliances" : category == RankingCategory.Outposts ? "outposts" : "level";
        var page = await requestApi.Send<RankingPage>("GET", "ranking?type=" + filter + "&page=" + pageNumber.ToString(CultureInfo.InvariantCulture));
        if (!UiActive || account == null || requestApi != api) return;
        rankingPage = page.page;
        rankingCategory = category;
        UpdateRankingColumns();
        rankPageLabel.Text = "Página " + rankingPage;
        rankPrevious.Enabled = rankingPage > 1;
        rankNext.Enabled = page.hasMore;
        rankedPlayers.Rows.Clear();
        foreach (var alliance in page.alliances ?? new RankedAlliance[0])
            AddRow(rankedPlayers, alliance, alliance.position.ToString("N0"), alliance.name, RankingMapLabel(alliance.mapVersion),
                decimal.Parse(alliance.points, CultureInfo.InvariantCulture).ToString("N0"), alliance.members.ToString("N0"));
        foreach (var player in page.players ?? new RankedPlayer[0])
        {
            string score = category == RankingCategory.Level ? player.level.ToString("N0")
                : category == RankingCategory.Outposts ? player.outposts.ToString("N0")
                : decimal.Parse(player.resources, CultureInfo.InvariantCulture).ToString("N0");
            AddRow(rankedPlayers, player, player.position.ToString("N0"), player.username, RankingMapLabel(player.mapVersion),
                score, player.attacks.ToString("N0"));
        }
        rankedPlayers.ClearSelection();
        Note(rankedPlayers.Rows.Count == 0 ? "Nenhum resultado neste ranking." : "");
    }

    private void UpdateRankingColumns()
    {
        bool byLevel = rankingCategory == RankingCategory.Level;
        bool stolen = rankingCategory == RankingCategory.Stolen;
        bool alliances = rankingCategory == RankingCategory.Alliances;
        bool outposts = rankingCategory == RankingCategory.Outposts;
        for (int i = 0; i < rankCategories.Length; i++) LauncherTheme.Navigation(rankCategories[i], i == (int)rankingCategory);
        rankedPlayers.Columns[1].HeaderText = alliances ? "Aliança" : "Jogador";
        rankedPlayers.Columns[3].HeaderText = alliances ? "Pontos de império" : byLevel ? "Nível" : outposts ? "Postos avançados" : stolen ? "Recursos roubados" : "Recursos perdidos";
        rankedPlayers.Columns[4].Visible = !byLevel && !outposts;
        rankedPlayers.Columns[4].HeaderText = alliances ? "Membros" : stolen ? "Ataques feitos" : "Ataques sofridos";
        rankRule.Text = alliances ? "Pontos de império dos membros" : byLevel ? "Nível do quintal principal" : outposts ? "Postos ativos no mapa 2" : "Soma dos saques registrados entre jogadores";
    }

    private static string RankingMapLabel(int? version)
    {
        return version >= 1 && version <= 3 ? "Mapa " + version : "Sem mapa";
    }

    private void BuildRankingProfilePreview()
    {
        rankedPlayers.ShowCellToolTips = false;
        rankedPlayers.CellMouseEnter += delegate(object sender, DataGridViewCellEventArgs args)
        {
            if (args.ColumnIndex == 1) PreviewRankingPlayer(args.RowIndex);
        };
        rankedPlayers.CellMouseLeave += delegate(object sender, DataGridViewCellEventArgs args)
        {
            if (args.ColumnIndex == 1 && args.RowIndex == rankingPreviewRow) CancelRankingPreview();
        };
        rankedPlayers.CellEnter += delegate(object sender, DataGridViewCellEventArgs args)
        {
            if (rankedPlayers.Focused && args.ColumnIndex == 1) PreviewRankingPlayer(args.RowIndex);
        };
        rankedPlayers.CellLeave += delegate(object sender, DataGridViewCellEventArgs args)
        {
            if (args.ColumnIndex == 1 && args.RowIndex == rankingPreviewRow) CancelRankingPreview();
        };
        rankedPlayers.CellDoubleClick += async delegate(object sender, DataGridViewCellEventArgs args)
        {
            if (args.ColumnIndex != 1 || args.RowIndex < 0) return;
            var player = rankedPlayers.Rows[args.RowIndex].Tag as RankedPlayer;
            if (player == null) return;
            CancelRankingPreview();
            await Perform(() => ViewPlayerProfile(player.id));
        };
        rankedPlayers.KeyDown += delegate(object sender, KeyEventArgs args)
        {
            if (args.KeyCode == Keys.Escape) CancelRankingPreview();
        };
        rankedPlayers.Scroll += delegate { CancelRankingPreview(); };
        rankedPlayers.MouseLeave += delegate { CancelRankingPreview(); };
        rankedPlayers.VisibleChanged += delegate { if (!rankedPlayers.Visible) CancelRankingPreview(); };
        rankedPlayers.EnabledChanged += delegate { if (!rankedPlayers.Enabled) CancelRankingPreview(); };
        Deactivate += delegate { CancelRankingPreview(); };
        rankingProfileTip.Popup += delegate(object sender, PopupEventArgs args)
        {
            string[] pieces = rankingPreviewText.Split(new[] { '\n' }, 2);
            var title = TextRenderer.MeasureText(pieces[0], LauncherTheme.Strong);
            var body = TextRenderer.MeasureText(pieces.Length > 1 ? pieces[1] : "", LauncherTheme.Body, new Size(320, 1000), RankingTipTextFlags);
            args.ToolTipSize = new Size(Math.Max(230, Math.Max(title.Width, body.Width) + 28), title.Height + body.Height + 30);
        };
        rankingProfileTip.Draw += delegate(object sender, DrawToolTipEventArgs args)
        {
            using (var fill = new SolidBrush(LauncherTheme.Raised))
            using (var border = new Pen(LauncherTheme.AccentBorder))
            {
                args.Graphics.FillRectangle(fill, args.Bounds);
                args.Graphics.DrawRectangle(border, 0, 0, args.Bounds.Width - 1, args.Bounds.Height - 1);
            }
            string[] pieces = args.ToolTipText.Split(new[] { '\n' }, 2);
            var title = new Rectangle(14, 12, args.Bounds.Width - 28, LauncherTheme.Strong.Height + 5);
            TextRenderer.DrawText(args.Graphics, pieces[0], LauncherTheme.Strong, title, LauncherTheme.Accent, TextFormatFlags.NoPrefix);
            if (pieces.Length > 1)
            {
                int top = title.Bottom + 6;
                var body = new Rectangle(14, top, args.Bounds.Width - 28, Math.Max(1, args.Bounds.Height - top - 8));
                TextRenderer.DrawText(args.Graphics, pieces[1], LauncherTheme.Body, body, LauncherTheme.Paper, RankingTipTextFlags);
            }
        };
    }

    private async void PreviewRankingPlayer(int row)
    {
        if (!UiActive || account == null || currentView != rankingTab || row < 0 || row >= rankedPlayers.Rows.Count) return;
        var player = rankedPlayers.Rows[row].Tag as RankedPlayer;
        if (player == null || rankingPreviewRow == row) return;
        CancelRankingPreview();
        rankingPreviewRow = row;
        var request = rankingPreviewRequest = CancellationTokenSource.CreateLinkedTokenSource(closing.Token);
        var requestApi = api;
        try
        {
            await Task.Delay(350, request.Token);
            if (!CanShowRankingPreview(request, requestApi, row, player)) return;
            LauncherPlayerProfile profile;
            if (!rankingProfiles.TryGetValue(player.id, out profile))
            {
                ShowRankingPreview(row, player.username + "\n" + RankingMapLabel(player.mapVersion) + "\nCarregando perfil…");
                profile = await requestApi.Send<LauncherPlayerProfile>("GET", "profiles/" + player.id, cancellation: request.Token);
                if (!CanShowRankingPreview(request, requestApi, row, player)) return;
                if (profile == null || profile.id != player.id) throw new InvalidOperationException("Perfil não confirmado.");
                rankingProfiles[player.id] = profile;
            }
            ShowRankingPreview(row, RankingProfileDescription(player, profile));
        }
        catch (Exception)
        {
            if (CanShowRankingPreview(request, requestApi, row, player))
                ShowRankingPreview(row, player.username + "\n" + RankingMapLabel(player.mapVersion) + "\nPerfil indisponível no momento. Duplo clique para abrir.");
        }
        finally
        {
            if (rankingPreviewRequest == request) rankingPreviewRequest = null;
            request.Dispose();
        }
    }

    private bool CanShowRankingPreview(CancellationTokenSource request, AccountApi requestApi, int row, RankedPlayer player)
    {
        return UiActive && rankingPreviewRequest == request && !request.IsCancellationRequested && requestApi == api &&
            account != null && currentView == rankingTab && rankedPlayers.Visible && rankedPlayers.Enabled &&
            row >= 0 && row < rankedPlayers.Rows.Count && ReferenceEquals(rankedPlayers.Rows[row].Tag, player);
    }

    private void ShowRankingPreview(int row, string text)
    {
        rankingPreviewText = text;
        var cell = rankedPlayers.GetCellDisplayRectangle(1, row, true);
        rankingProfileTip.Show(text, rankedPlayers, new Point(cell.Left + 8, cell.Bottom + 4), 15000);
    }

    private void CancelRankingPreview()
    {
        var request = rankingPreviewRequest;
        rankingPreviewRequest = null;
        rankingPreviewRow = -1;
        rankingPreviewText = "";
        if (request != null) request.Cancel();
        if (UiActive && rankedPlayers.IsHandleCreated && !rankedPlayers.IsDisposed) rankingProfileTip.Hide(rankedPlayers);
    }

    private static string RankingProfileDescription(RankedPlayer player, LauncherPlayerProfile profile)
    {
        var missions = profile.missions ?? new PlayerMission[0];
        var location = profile.location;
        var lines = new List<string> { profile.username,
            (profile.moderator ? "Moderação" : "Jogador") + " · " + (profile.level.HasValue ? "Nível " + profile.level : "Sem quintal"),
            RankingMapLabel(location != null ? location.mapVersion : player.mapVersion) +
                (location != null && !string.IsNullOrWhiteSpace(location.world) ? " · " + location.world : "") };
        if (location != null) lines.Add("Coordenadas: X " + location.x + " · Y " + location.y);
        if (profile.relation == "friends") lines.Add("Amigos");
        if (profile.relation == "pending_incoming") lines.Add("Pedido de amizade recebido");
        if (profile.relation == "pending_outgoing") lines.Add("Pedido de amizade enviado");
        int rewards = missions.Count(mission => mission.claimed);
        lines.Add("Missões concluídas: " + missions.Length + " · " + rewards + (rewards == 1 ? " recompensa coletada" : " recompensas coletadas"));
        lines.Add("Duplo clique para abrir o perfil completo.");
        return string.Join("\n", lines);
    }

    private async Task LoadNews()
    {
        var requestApi = api;
        long request = ++newsRequest;
        var feed = await requestApi.Send<NewsFeed>("GET", "news");
        if (IsDisposed || account == null || requestApi != api || request != newsRequest) return;
        var articles = feed.articles ?? new NewsArticle[0];
        ObserveNews(articles);
        if (renderedNews != null && articles.Length == renderedNews.Length && articles.Zip(renderedNews, (a, b) =>
            a.title == b.title && a.body == b.body && a.publishedOn == b.publishedOn).All(same => same)) return;
        renderedNews = articles;
        newsArticles.Clear();
        foreach (var article in articles)
        {
            DateTime date;
            if (DateTime.TryParseExact(article.publishedOn, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out date))
                AppendNews(date.ToString("dd/MM/yyyy") + Environment.NewLine, LauncherTheme.Small, LauncherTheme.Muted);
            AppendNews(article.title + Environment.NewLine, LauncherTheme.Heading, LauncherTheme.Accent);
            AppendNews(article.body + Environment.NewLine + Environment.NewLine, LauncherTheme.Body, LauncherTheme.Paper);
        }
        if (newsArticles.TextLength == 0)
            AppendNews("Nenhuma notícia publicada.", LauncherTheme.Body, LauncherTheme.Muted);
        newsArticles.Select(0, 0);
        newsArticles.ScrollToCaret();
    }

    private async void RefreshOpenNews(object sender, EventArgs e)
    {
        if (account == null || refreshingNews == api || (busy && sender == overviewTimer)) return;
        var requestApi = api;
        refreshingNews = requestApi;
        try { await LoadNews(); }
        catch (Exception) { /* Keep the last feed when a background refresh fails. */ }
        finally { if (refreshingNews == requestApi) refreshingNews = null; }
    }

    private void AppendNews(string text, Font font, Color color)
    {
        newsArticles.Select(newsArticles.TextLength, 0);
        newsArticles.SelectionFont = font;
        newsArticles.SelectionColor = color;
        newsArticles.AppendText(text);
    }

    private void ResetCommunity()
    {
        CancelRankingPreview();
        rankingProfiles.Clear();
        rankingCategory = RankingCategory.Level;
        rankingPage = 1;
        rankPageLabel.Text = "Página 1";
        rankPrevious.Enabled = rankNext.Enabled = false;
        rankedPlayers.Rows.Clear();
        UpdateRankingColumns();
        newsRequest++;
        renderedNews = null;
        newsArticles.Clear();
        newsManagementRows.Rows.Clear();
    }

    private async void RefreshOverview(object sender, EventArgs e)
    {
        if (!UiActive || fetchingOverview) return;
        fetchingOverview = true;
        try
        {
            var overview = await publicHomeApi.Send<ServerOverview>("GET", "overview", cancellation: closing.Token);
            if (UiActive)
                SetServerCounts(overview.registered, overview.online);
        }
        catch (Exception)
        {
            if (UiActive && lastOverview == null)
            {
                serverCounters.LinkArea = new LinkArea(0, 0);
                serverCounters.Text = "Contadores indisponíveis";
            }
        }
        try
        {
            var status = await publicHomeApi.Send<ServerStatus>("GET", "overview/status", cancellation: closing.Token);
            if (UiActive) serverStatus.Text = "Mapa 3: " + (status.map3Enabled ? "ativado" : "desativado")
                + "   •   Eventos: " + (status.events.Length == 0 ? "nenhum em andamento" : string.Join(", ", status.events));
        }
        catch (Exception)
        {
            if (UiActive) serverStatus.Text = "Status do servidor indisponível";
        }
        finally { fetchingOverview = false; }
    }

    private void SetServerCounts(int registered, int online)
    {
        lastOverview = new ServerOverview { registered = registered, online = online };
        UpdateServerCountLink();
    }

    private void UpdateServerCountLink()
    {
        serverCounters.LinkArea = new LinkArea(0, 0);
        serverCounters.TabStop = account != null && lastOverview != null;
        serverCounters.AccessibleName = account == null ? "Contas cadastradas e online" : "Contas cadastradas e online. Ver jogadores online";
        if (lastOverview == null) return;
        string totals = lastOverview.registered.ToString("N0") + " contas cadastradas   •   ";
        string onlineText = lastOverview.online.ToString("N0") + " online";
        serverCounters.Text = totals + onlineText;
        if (account != null) serverCounters.LinkArea = new LinkArea(totals.Length, onlineText.Length);
    }

    private async Task ShowOnlinePlayers()
    {
        if (account == null) return;
        var requestApi = api;
        var presence = await requestApi.Send<ServerPresence>("GET", "overview/online");
        if (requestApi != api || account == null || IsDisposed) return;

        var players = presence.players;
        SetServerCounts(presence.registered, players.Length);
        using (var dialog = new Form
        {
            Text = "Jogadores online", StartPosition = FormStartPosition.CenterParent,
            ClientSize = new Size(370, 430), MinimumSize = new Size(300, 260),
            BackColor = LauncherTheme.Canvas, ForeColor = LauncherTheme.Paper,
            Font = LauncherTheme.Body, ShowInTaskbar = false, MinimizeBox = false,
        })
        {
            var layout = new TableLayoutPanel
            {
                Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 2, Padding = new Padding(16),
            };
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            if (players.Length == 0)
                layout.Controls.Add(Caption("Nenhum jogador online agora."), 0, 0);
            else
            {
                var list = new ListBox
                {
                    Dock = DockStyle.Fill, IntegralHeight = false, BackColor = LauncherTheme.FieldFill,
                    ForeColor = LauncherTheme.Paper, AccessibleName = "Jogadores online",
                };
                list.Items.AddRange(players);
                layout.Controls.Add(list, 0, 0);
            }

            var close = LauncherTheme.Button("Fechar");
            close.Anchor = AnchorStyles.Right;
            close.DialogResult = DialogResult.Cancel;
            dialog.CancelButton = close;
            layout.Controls.Add(close, 0, 1);
            dialog.Controls.Add(layout);
            LauncherTheme.StyleCaption(dialog.Handle);
            dialog.ShowDialog(this);
        }
    }
}
