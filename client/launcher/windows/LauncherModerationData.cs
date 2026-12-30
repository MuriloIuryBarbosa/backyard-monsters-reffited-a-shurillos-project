using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private enum DatabaseView { Overview, Yards, Gifts, Alliances }

    private readonly Panel databasePanel = new Panel { Dock = DockStyle.Fill };
    private readonly Panel moderationContent = new Panel { Dock = DockStyle.Fill };
    private readonly DataGridView databaseRows = LauncherTheme.PlayerList("Indicador", "Total");
    private readonly Label databasePageLabel = Caption("");
    private readonly ComboBox allianceTable = Choices("Alianças", "Membros", "Estatísticas", "Convites", "Relações", "Poderes", "Mensagens e eventos");
    private static readonly string[] AllianceTables = { "alliances", "members", "stats", "invites", "relationships", "powerups", "messages" };
    private readonly TextBox allianceSearch = new TextBox { AccessibleName = "Nome ou ID da aliança", MaxLength = 60 };
    private Control[] allianceFilters;
    private string allianceSearchTerm = "";
    private Button databasePrevious, databaseNext;
    private DatabaseView databaseView;
    private int databasePage = 1;
    private enum ModerationSection { Players, Overview, Yards, Gifts, Alliances, Events, Shiny, FanQuest, News, Carousel, Infrastructure }
    private readonly Dictionary<ModerationSection, Button> moderationSections = new Dictionary<ModerationSection, Button>();
    private readonly TableLayoutPanel moderationOverview = new TableLayoutPanel { Dock = DockStyle.Fill,
        ColumnCount = 3, RowCount = 1, AutoScroll = true, Visible = false };
    private readonly Label databaseTitle = Caption("Visão geral");

    private void BuildModerationDatabase()
    {
        var sections = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 5, RowCount = 5,
            Padding = new Padding(8, 0, 0, 5), BackColor = LauncherTheme.Rail };
        for (int i = 0; i < 5; i++) sections.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 20));
        sections.RowStyles.Add(new RowStyle(SizeType.Absolute, 22));
        sections.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        sections.RowStyles.Add(new RowStyle(SizeType.Absolute, 22));
        sections.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        sections.RowStyles.Add(new RowStyle(SizeType.Absolute, 0));
        var operations = NavigationGroup("GESTÃO DO SERVIDOR");
        var contentGroup = NavigationGroup("DADOS E PUBLICAÇÕES");
        operations.Dock = contentGroup.Dock = DockStyle.Fill;
        sections.Controls.Add(operations, 0, 0);
        sections.SetColumnSpan(operations, 5);
        sections.Controls.Add(contentGroup, 0, 2);
        sections.SetColumnSpan(contentGroup, 5);
        AddModerationSection(sections, ModerationSection.Overview, "Visão geral", () => LoadDatabase(DatabaseView.Overview, 1));
        AddModerationSection(sections, ModerationSection.Players, "Jogadores", async () =>
        {
            ShowModerationPlayers();
            await LoadPlayers();
        });
        AddModerationSection(sections, ModerationSection.Shiny, "Distribuir Shiny", async () =>
        {
            await LoadModerationShiny();
            ShowShinySection(0);
        });
        AddModerationSection(sections, ModerationSection.Events, "Eventos", LoadModerationEvents);
        AddModerationSection(sections, ModerationSection.FanQuest, "Fan-Tástico", () => LoadFanQuestRequests(1));
        AddModerationSection(sections, ModerationSection.Yards, "Quintais", () => LoadDatabase(DatabaseView.Yards, 1));
        AddModerationSection(sections, ModerationSection.Gifts, "Presentes", () => LoadDatabase(DatabaseView.Gifts, 1));
        AddModerationSection(sections, ModerationSection.Alliances, "Alianças", () => LoadDatabase(DatabaseView.Alliances, 1));
        AddModerationSection(sections, ModerationSection.News, "Publicações", () => OpenNewsManagement(1));
        AddModerationSection(sections, ModerationSection.Carousel, "Carrossel e loja", EditCarousel);
        AddModerationSection(sections, ModerationSection.Infrastructure, "Infraestrutura", OpenInfrastructure);

        var tools = Flow(false);
        tools.Controls.Add(databaseTitle);
        tools.Controls.Add(AsyncButton("Atualizar", () => LoadDatabase(databaseView, databasePage)));
        allianceTable.Width = 155;
        allianceTable.AccessibleName = "Tabela de alianças";
        allianceTable.SelectedIndexChanged += async delegate
        {
            if (databaseView == DatabaseView.Alliances) await Perform(() => LoadDatabase(DatabaseView.Alliances, 1));
        };
        allianceFilters = new Control[] {
            allianceTable, Caption("Nome ou ID"), LauncherTheme.Field(allianceSearch, 175),
            AsyncButton("Buscar", async delegate
            {
                allianceSearchTerm = allianceSearch.Text.Trim();
                await LoadDatabase(DatabaseView.Alliances, 1);
            }),
        };
        tools.Controls.AddRange(allianceFilters);
        var pages = Flow(false);
        databasePrevious = AsyncButton("Anterior", () => LoadDatabase(databaseView, databasePage - 1));
        databaseNext = AsyncButton("Próxima", () => LoadDatabase(databaseView, databasePage + 1));
        pages.Controls.AddRange(new Control[] { databasePrevious, databasePageLabel, databaseNext });
        for (int i = 0; i < 3; i++) moderationOverview.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f / 3));
        moderationOverview.RowStyles.Add(new RowStyle(SizeType.Absolute, 208));
        var databaseContent = new Panel { Dock = DockStyle.Fill, Margin = Padding.Empty };
        databaseContent.Controls.Add(databaseRows);
        databaseContent.Controls.Add(moderationOverview);
        databasePanel.Controls.Add(Table(tools, databaseContent, pages));

        moderationContent.Controls.Add(modPlayers);
        moderationContent.Controls.Add(databasePanel);
        BuildModerationEvents();
        moderationContent.Controls.Add(eventsPanel);
        moderationContent.Controls.Add(shinyPanel);
        BuildModerationFanQuest();
        moderationContent.Controls.Add(fanQuestPanel);
        BuildInfrastructure();
        var layout = new TableLayoutPanel { ColumnCount = 1, RowCount = 2, Dock = DockStyle.Fill };
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 132));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.Controls.Add(sections, 0, 0);
        layout.Controls.Add(moderationContent, 0, 1);
        modTab.Controls.Add(layout);
        infrastructureNavRow = sections.RowStyles[4];
        infrastructureLayoutRow = layout.RowStyles[0];
        ShowModerationPlayers();
    }

    private void AddModerationSection(TableLayoutPanel sections, ModerationSection section, string text, Func<Task> open)
    {
        var button = AsyncButton(text, open);
        button.AutoSize = false;
        button.AutoEllipsis = true;
        button.Dock = DockStyle.Fill;
        button.Padding = Padding.Empty;
        button.Margin = new Padding(0, 0, 8, 0);
        moderationSections.Add(section, button);
        int index = moderationSections.Count - 1;
        if (section == ModerationSection.Infrastructure)
        {
            sections.Controls.Add(button, 0, 4);
            sections.SetColumnSpan(button, 5);
            button.Visible = false;
        }
        else sections.Controls.Add(button, index % 5, index < 5 ? 1 : 3);
    }

    private void ShowModerationSurface(Panel panel, ModerationSection section)
    {
        foreach (var item in moderationSections) LauncherTheme.Navigation(item.Value, item.Key == section);
        modPlayers.Visible = panel == modPlayers;
        databasePanel.Visible = panel == databasePanel;
        eventsPanel.Visible = panel == eventsPanel;
        shinyPanel.Visible = panel == shinyPanel;
        fanQuestPanel.Visible = panel == fanQuestPanel;
        infrastructurePanel.Visible = panel == infrastructurePanel;
        if (newsManagement.Parent == moderationContent) newsManagement.Visible = panel == newsManagement;
        if (currentView == modTab) this.section.Text = modNav.Text;
        panel.BringToFront();
    }

    private void ShowModerationPlayers()
    {
        ClearModerationDatabase();
        ClearModerationEvents();
        ShowModerationSurface(modPlayers, ModerationSection.Players);
    }

    private void ClearModerationDatabase()
    {
        databaseRows.Rows.Clear();
        databasePage = 1;
        databaseView = DatabaseView.Overview;
        allianceSearchTerm = "";
        allianceSearch.Clear();
        allianceTable.SelectedIndex = 0;
        databasePanel.Visible = false;
    }

    private async Task LoadDatabase(DatabaseView view, int number)
    {
        if (!Moderator || number < 1) return;
        bool more = false;
        try
        {
            const string url = "moderation/database";
            string query = "?page=" + number.ToString(CultureInfo.InvariantCulture);
            switch (view)
            {
                case DatabaseView.Yards:
                    var yards = await api.Send<DatabasePage<DatabaseYard>>("GET", url + "/yards" + query);
                    SetDatabaseColumns("ID do quintal", "Dono", "Tipo", "Nível", "Mapa", "Último salvamento");
                    foreach (var yard in yards.rows)
                    {
                        string type = yard.type == "outpost" ? "Posto avançado" : yard.type == "inferno" ? "Inferno" : "Principal";
                        string savedAt = yard.savedAt > 0 ? DateTimeOffset.FromUnixTimeSeconds(yard.savedAt).ToLocalTime().ToString("dd/MM/yyyy HH:mm") : "—";
                        AddRow(databaseRows, yard, yard.id, yard.owner, type, yard.level.ToString(), yard.mapVersion.ToString(), savedAt);
                    }
                    more = yards.hasMore;
                    break;
                case DatabaseView.Gifts:
                    var gifts = await api.Send<DatabasePage<DatabaseGift>>("GET", url + "/gifts" + query);
                    SetDatabaseColumns("ID", "Remetente", "Destinatário", "Enviado em", "Resgatado em");
                    foreach (var gift in gifts.rows)
                        AddRow(databaseRows, gift, gift.id.ToString(), gift.sender, gift.recipient,
                            DatabaseDate(gift.sentAt, "—"), DatabaseDate(gift.claimedAt, "Pendente"));
                    more = gifts.hasMore;
                    break;
                case DatabaseView.Alliances:
                    var table = await api.Send<AllianceDatabasePage>("GET", url + "/alliances" + query +
                        "&table=" + AllianceTables[allianceTable.SelectedIndex] + "&search=" + Uri.EscapeDataString(allianceSearchTerm));
                    SetDatabaseColumns(table.columns);
                    foreach (var row in table.rows)
                        AddRow(databaseRows, null, Array.ConvertAll(row, value => value ?? "—"));
                    more = table.hasMore;
                    break;
                default:
                    var overview = await api.Send<ModerationDatabaseOverview>("GET", url);
                    RenderModerationOverview(overview);
                    break;
            }
        }
        catch (AccountApiException error)
        {
            if (error.Status == System.Net.HttpStatusCode.Forbidden)
            {
                ClearModerationDatabase();
                ShowView(home, homeNav);
                modNav.Visible = false;
            }
            throw;
        }
        databaseView = view;
        databasePage = number;
        moderationOverview.Visible = view == DatabaseView.Overview;
        databaseRows.Visible = view != DatabaseView.Overview;
        databaseTitle.Text = view == DatabaseView.Overview ? "Visão geral da VPS" :
            view == DatabaseView.Yards ? "Quintais" : view == DatabaseView.Gifts ? "Presentes" : "Alianças";
        foreach (var control in allianceFilters) control.Visible = view == DatabaseView.Alliances;
        databaseRows.AutoSizeColumnsMode = view == DatabaseView.Alliances
            ? DataGridViewAutoSizeColumnsMode.DisplayedCells : DataGridViewAutoSizeColumnsMode.Fill;
        databasePrevious.Visible = databaseNext.Visible = databasePageLabel.Visible = view != DatabaseView.Overview;
        databasePrevious.Enabled = number > 1;
        databaseNext.Enabled = more;
        databasePageLabel.Text = "Página " + number;
        databaseRows.ClearSelection();
        var section = view == DatabaseView.Yards ? ModerationSection.Yards
            : view == DatabaseView.Gifts ? ModerationSection.Gifts
            : view == DatabaseView.Alliances ? ModerationSection.Alliances : ModerationSection.Overview;
        ShowModerationSurface(databasePanel, section);
        Note(view != DatabaseView.Overview && databaseRows.Rows.Count == 0 ? "Nenhum registro nesta página." : "");
    }

    private void SetDatabaseColumns(params string[] headings)
    {
        databaseRows.Rows.Clear();
        databaseRows.Columns.Clear();
        foreach (string heading in headings) databaseRows.Columns.Add(heading, heading);
    }

    private void RenderModerationOverview(ModerationDatabaseOverview data)
    {
        while (moderationOverview.Controls.Count > 0) moderationOverview.Controls[0].Dispose();
        AddOverviewCard("Contas cadastradas", data.accounts.registered,
            "Arquivadas: " + data.accounts.archived, "Banidas: " + data.accounts.banned,
            "Moderadores ativos: " + data.accounts.moderators);
        AddOverviewCard("Quintais principais", data.yards.main,
            "Postos avançados: " + data.yards.outposts, "Inferno: " + data.yards.inferno);
        AddOverviewCard("Presentes enviados", data.gifts.sent,
            "Resgatados: " + data.gifts.claimed, "Pendentes: " + (data.gifts.sent - data.gifts.claimed));
    }

    private void AddOverviewCard(string title, int value, params string[] detail)
    {
        var card = Flow(true);
        card.Dock = DockStyle.Fill;
        card.BackColor = LauncherTheme.Rail;
        card.Padding = new Padding(14);
        card.Margin = new Padding(0, 0, 8, 8);
        var heading = Caption(title);
        heading.Font = LauncherTheme.Strong;
        heading.ForeColor = LauncherTheme.Paper;
        card.Controls.Add(heading);
        var number = CardTitle(value.ToString("N0"));
        number.Font = LauncherTheme.Metric;
        number.ForeColor = LauncherTheme.Accent;
        card.Controls.Add(number);
        foreach (var item in detail)
        {
            var label = Caption(item);
            label.Font = LauncherTheme.Body;
            label.Margin = new Padding(0, 5, 0, 5);
            card.Controls.Add(label);
        }
        moderationOverview.Controls.Add(card, moderationOverview.Controls.Count, 0);
    }

    private static string DatabaseDate(string value, string fallback)
    {
        DateTimeOffset date;
        return DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.None, out date)
            ? date.ToLocalTime().ToString("dd/MM/yyyy HH:mm") : fallback;
    }
}

public sealed class AllianceDatabasePage
{
    public string[] columns { get; set; }
    public string[][] rows { get; set; }
    public bool hasMore { get; set; }
}

public sealed class DatabasePage<T>
{
    public T[] rows { get; set; }
    public bool hasMore { get; set; }
}

public sealed class DatabaseYard
{
    public string id { get; set; }
    public string owner { get; set; }
    public string type { get; set; }
    public int level { get; set; }
    public int mapVersion { get; set; }
    public long savedAt { get; set; }
}

public sealed class DatabaseGift
{
    public int id { get; set; }
    public string sender { get; set; }
    public string recipient { get; set; }
    public string sentAt { get; set; }
    public string claimedAt { get; set; }
}

public sealed class ModerationDatabaseOverview
{
    public DatabaseAccounts accounts { get; set; }
    public DatabaseYards yards { get; set; }
    public DatabaseGifts gifts { get; set; }
}

public sealed class DatabaseAccounts
{
    public int registered { get; set; }
    public int archived { get; set; }
    public int banned { get; set; }
    public int moderators { get; set; }
}

public sealed class DatabaseYards
{
    public int main { get; set; }
    public int outposts { get; set; }
    public int inferno { get; set; }
}

public sealed class DatabaseGifts
{
    public int sent { get; set; }
    public int claimed { get; set; }
}
