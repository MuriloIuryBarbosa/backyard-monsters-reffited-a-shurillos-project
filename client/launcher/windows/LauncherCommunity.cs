using System;
using System.Drawing;
using System.Globalization;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private readonly Panel rankingTab = new Panel { Dock = DockStyle.Fill };
    private readonly Panel newsTab = new Panel { Dock = DockStyle.Fill };
    private readonly DataGridView rankedPlayers = LauncherTheme.PlayerList("Posição", "Jogador", "Nível");
    private readonly Label rankPageLabel = Caption("");
    private readonly Label serverCounters = new Label
    {
        Dock = DockStyle.Right, Width = 275, TextAlign = ContentAlignment.MiddleRight, AutoEllipsis = true,
        ForeColor = LauncherTheme.Accent, Font = LauncherTheme.Strong,
        AccessibleName = "Jogadores cadastrados e online",
    };
    private readonly Timer overviewTimer = new Timer { Interval = 30000 };
    private readonly RichTextBox newsArticles = new RichTextBox
    {
        Dock = DockStyle.Fill, ReadOnly = true, HideSelection = true, DetectUrls = false,
        BorderStyle = BorderStyle.None, BackColor = LauncherTheme.FieldFill, ForeColor = LauncherTheme.Paper,
        Font = LauncherTheme.Body, ScrollBars = RichTextBoxScrollBars.Vertical,
    };
    private Button rankingNav, newsNav, logoffButton, rankPrevious, rankNext;
    private int rankingPage = 1;
    private AccountApi fetchingOverview;

    private void BuildCommunity()
    {
        var toolbar = Flow(false);
        toolbar.Controls.Add(Caption("Nível do quintal principal"));
        toolbar.Controls.Add(AsyncButton("Atualizar", () => LoadRanking(rankingPage)));
        toolbar.Controls.Add(AsyncButton("Ver perfil", ViewSelectedRankingProfile));
        var pagination = Flow(false);
        rankPrevious = AsyncButton("Anterior", () => LoadRanking(rankingPage - 1));
        rankNext = AsyncButton("Próxima", () => LoadRanking(rankingPage + 1));
        rankedPlayers.Columns[0].FillWeight = 55;
        rankedPlayers.Columns[1].FillWeight = 235;
        ResetCommunity();
        pagination.Controls.Add(rankPrevious);
        pagination.Controls.Add(rankPageLabel);
        pagination.Controls.Add(rankNext);
        rankingTab.Controls.Add(Table(toolbar, rankedPlayers, pagination));

        var newsToolbar = Flow(false);
        newsToolbar.Dock = DockStyle.Top;
        newsToolbar.Height = 54;
        newsToolbar.Controls.Add(AsyncButton("Atualizar notícias", LoadNews));
        var newsPanel = new Panel { Dock = DockStyle.Fill, BackColor = LauncherTheme.Surface, Padding = new Padding(18) };
        newsPanel.Controls.Add(newsArticles);
        newsPanel.Controls.Add(newsToolbar);
        newsTab.Controls.Add(newsPanel);

        overviewTimer.Tick += RefreshOverview;
    }

    private async Task LoadRanking(int pageNumber)
    {
        var page = await api.Send<RankingPage>("GET", "ranking?page=" + pageNumber);
        rankingPage = page.page;
        rankPageLabel.Text = "Página " + rankingPage;
        rankPrevious.Enabled = rankingPage > 1;
        rankNext.Enabled = page.hasMore;
        rankedPlayers.Rows.Clear();
        foreach (var player in page.players ?? new RankedPlayer[0])
            AddRow(rankedPlayers, player, player.position.ToString("N0"), player.username, player.level.ToString("N0"));
        rankedPlayers.ClearSelection();
        Note(rankedPlayers.Rows.Count == 0 ? "Nenhum jogador neste ranking." : "");
    }

    private async Task LoadNews()
    {
        var feed = await api.Send<NewsFeed>("GET", "news");
        newsArticles.Clear();
        foreach (var article in feed.articles ?? new NewsArticle[0])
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

    private void AppendNews(string text, Font font, Color color)
    {
        newsArticles.Select(newsArticles.TextLength, 0);
        newsArticles.SelectionFont = font;
        newsArticles.SelectionColor = color;
        newsArticles.AppendText(text);
    }

    private void ResetCommunity()
    {
        rankingPage = 1;
        rankPageLabel.Text = "Página 1";
        rankPrevious.Enabled = rankNext.Enabled = false;
        rankedPlayers.Rows.Clear();
        newsArticles.Clear();
    }

    private async void RefreshOverview(object sender, EventArgs e)
    {
        if (account == null || fetchingOverview == api) return;
        var requestApi = api;
        fetchingOverview = requestApi;
        try
        {
            var overview = await requestApi.Send<ServerOverview>("GET", "overview");
            if (requestApi == api && account != null && !IsDisposed)
                serverCounters.Text = overview.registered.ToString("N0") + " cadastrados   •   " + overview.online.ToString("N0") + " online";
        }
        catch (Exception)
        {
            if (requestApi == api && account != null && !IsDisposed)
                serverCounters.Text = "Contadores indisponíveis";
        }
        finally { if (fetchingOverview == requestApi) fetchingOverview = null; }
    }
}
