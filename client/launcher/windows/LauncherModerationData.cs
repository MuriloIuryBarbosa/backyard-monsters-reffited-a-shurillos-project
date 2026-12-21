using System;
using System.Collections.Generic;
using System.Globalization;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private enum DatabaseView { Overview, Yards, Gifts, Alliances }

    private readonly Panel databasePanel = new Panel { Dock = DockStyle.Fill };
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
    private enum ModerationSection { Players, Overview, Yards, Gifts, Alliances, Events, Shiny, FanQuest }
    private readonly Dictionary<ModerationSection, Button> moderationSections = new Dictionary<ModerationSection, Button>();

    private void BuildModerationDatabase()
    {
        var sections = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 8, RowCount = 1,
            Padding = new Padding(10, 7, 2, 7) };
        foreach (int width in new[] { 12, 16, 10, 15, 10, 12, 11, 14 }) sections.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, width));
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
        AddModerationSection(sections, ModerationSection.Overview, "Dados da VPS", () => LoadDatabase(DatabaseView.Overview, 1));
        AddModerationSection(sections, ModerationSection.Yards, "Quintais", () => LoadDatabase(DatabaseView.Yards, 1));
        AddModerationSection(sections, ModerationSection.Gifts, "Presentes", () => LoadDatabase(DatabaseView.Gifts, 1));
        AddModerationSection(sections, ModerationSection.Alliances, "Alianças", () => LoadDatabase(DatabaseView.Alliances, 1));
        AddModerationSection(sections, ModerationSection.FanQuest, "Fan-Tástico", () => LoadFanQuestRequests(1));

        var tools = Flow(false);
        tools.Controls.Add(Caption("Dados da VPS"));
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
        databasePanel.Controls.Add(Table(tools, databaseRows, pages));

        var content = new Panel { Dock = DockStyle.Fill };
        content.Controls.Add(modPlayers);
        content.Controls.Add(databasePanel);
        BuildModerationEvents();
        content.Controls.Add(eventsPanel);
        content.Controls.Add(shinyPanel);
        BuildModerationFanQuest();
        content.Controls.Add(fanQuestPanel);
        var layout = new TableLayoutPanel { ColumnCount = 1, RowCount = 2, Dock = DockStyle.Fill };
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 54));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.Controls.Add(sections, 0, 0);
        layout.Controls.Add(content, 0, 1);
        modTab.Controls.Add(layout);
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
        sections.Controls.Add(button, moderationSections.Count - 1, 0);
    }

    private void ShowModerationSurface(Panel panel, ModerationSection section)
    {
        foreach (var item in moderationSections) LauncherTheme.Navigation(item.Value, item.Key == section);
        modPlayers.Visible = panel == modPlayers;
        databasePanel.Visible = panel == databasePanel;
        eventsPanel.Visible = panel == eventsPanel;
        shinyPanel.Visible = panel == shinyPanel;
        fanQuestPanel.Visible = panel == fanQuestPanel;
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
                    SetDatabaseColumns("Grupo", "Indicador", "Total");
                    AddMetric("Contas", "Cadastradas", overview.accounts.registered);
                    AddMetric("Contas", "Arquivadas", overview.accounts.archived);
                    AddMetric("Contas", "Banidas e não arquivadas", overview.accounts.banned);
                    AddMetric("Contas", "Moderadores ativos", overview.accounts.moderators);
                    AddMetric("Quintais", "Principais", overview.yards.main);
                    AddMetric("Quintais", "Postos avançados", overview.yards.outposts);
                    AddMetric("Quintais", "Inferno", overview.yards.inferno);
                    AddMetric("Presentes", "Enviados", overview.gifts.sent);
                    AddMetric("Presentes", "Resgatados", overview.gifts.claimed);
                    AddMetric("Presentes", "Pendentes", overview.gifts.sent - overview.gifts.claimed);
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
        Note(databaseRows.Rows.Count == 0 ? "Nenhum registro nesta página." : "");
    }

    private void SetDatabaseColumns(params string[] headings)
    {
        databaseRows.Rows.Clear();
        databaseRows.Columns.Clear();
        foreach (string heading in headings) databaseRows.Columns.Add(heading, heading);
    }

    private void AddMetric(string group, string name, int value)
    {
        AddRow(databaseRows, null, group, name, value.ToString("N0"));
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
