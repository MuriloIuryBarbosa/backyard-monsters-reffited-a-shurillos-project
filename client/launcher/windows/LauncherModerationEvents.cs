using System;
using System.Collections.Generic;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private const string EventApi = "moderation/events";
    private readonly Panel eventsPanel = new Panel { Dock = DockStyle.Fill };
    private readonly DataGridView eventRows = LauncherTheme.PlayerList("Evento", "Situação", "Programação", "Início", "Término");
    private readonly Label eventStatus = Caption("");
    private void BuildModerationEvents()
    {
        var sections = Flow(false);
        sections.Controls.Add(AsyncButton("Configurar evento", EditCalendarEvent));
        sections.Controls.Add(AsyncButton("Caçada ao Krallen", EditEventSettings));
        sections.Controls.Add(AsyncButton("DAVE Club", EditDaveClub));
        sections.Controls.Add(AsyncButton("Mapa 3", EditMap3));
        sections.Controls.Add(AsyncButton("Atualizar", LoadModerationEvents));
        var actions = Flow(false);
        actions.Controls.Add(AsyncButton("Pontuação Krallen", ShowKrallenScores));
        actions.Controls.Add(eventStatus);
        eventRows.Columns[0].FillWeight = 220;
        eventsPanel.Controls.Add(Table(sections, eventRows, actions));
    }

    private void ClearModerationEvents()
    {
        eventsPanel.Visible = false;
        eventRows.Rows.Clear();
    }

    private async Task LoadModerationEvents()
    {
        if (!Moderator) return;
        var events = await api.Send<ModerationEventsData>("GET", EventApi);
        eventRows.Rows.Clear();
        foreach (var item in events.events ?? new CalendarEventData[0])
            AddRow(eventRows, item, item.name, CalendarState(item.state), CalendarRecurrence(item),
                item.start.HasValue ? EventDate(item.start.Value) : "—", item.end.HasValue ? EventDate(item.end.Value) : "—");
        string status = events.krallenOpen ? "Caçada ativa"
            : events.settings.krallenEnabled ? "Início em " + EventDate(events.settings.krallenStartAt) : "Caçada desativada";
        eventStatus.Text = status + "  ·  Fim da rodada " + EventDate(events.roundEnd)
            + (events.pendingRules != null ? "  ·  Novas regras programadas" : "")
            + (events.settings.map3Enabled != false ? "  ·  Mapa 3 ativo" : "  ·  Mapa 3 pausado");
        eventRows.ClearSelection();
        ShowModerationSurface(eventsPanel, ModerationSection.Events);
        Note("Selecione um evento para configurar sua programação.");
    }

    private static string CalendarState(string state)
    {
        switch (state)
        {
            case "active": return "Em andamento";
            case "countdown": return "Contagem regressiva";
            case "scheduled": return "Agendado";
            case "disabled": return "Desativado";
            case "ended": return "Encerrado";
            case "closing": return "Em encerramento";
            case "blocked": return "Aguardando invasão";
            default: return "Sem data";
        }
    }

    private static string CalendarRecurrence(CalendarEventData item)
    {
        if (item.startAt.HasValue || item.recurrence == "manual") return "Manual";
        if (item.recurrence == "weekly") return "Semanal";
        if (item.recurrence == "annual") return "Anual";
        return "Calendário mensal";
    }

    private async Task EditCalendarEvent()
    {
        var selected = Selected<CalendarEventData>(eventRows);
        if (selected == null) { Note("Selecione um evento na lista."); return; }
        var data = await api.Send<ModerationEventsData>("GET", EventApi);
        var item = Array.Find(data.events, row => row.@event == selected.@event);
        if (item == null) { await LoadModerationEvents(); return; }
        object startAt = item.startAt;
        bool enabledValue = item.enabled;
        using (var dialog = EventDialog(item.name, 640, 345))
        {
            var fields = Flow(true);
            fields.AutoScroll = true;
            fields.Padding = new Padding(16);
            fields.Controls.Add(Caption(CalendarState(item.state) + "  ·  Duração: " + item.runDays + " dias"));
            if (!String.IsNullOrEmpty(item.detail))
            {
                var detail = Caption(item.detail);
                detail.MaximumSize = new Size(580, 0);
                fields.Controls.Add(detail);
            }
            var enabled = EventCheck("Evento habilitado", item.enabled);
            var automatic = EventCheck("Usar programação automática", !item.startAt.HasValue && item.recurrence != "manual");
            automatic.Visible = item.recurrence != "manual";
            var startTime = item.startAt ?? Math.Max(data.now + 60, item.start ?? 0);
            var date = new DateTimePicker { Format = DateTimePickerFormat.Custom, CustomFormat = "dd/MM/yyyy HH:mm",
                Width = 190, Value = DateTimeOffset.FromUnixTimeSeconds(startTime).LocalDateTime, Enabled = !automatic.Checked };
            automatic.CheckedChanged += delegate { date.Enabled = !automatic.Checked; };
            fields.Controls.Add(enabled);
            if (automatic.Visible) fields.Controls.Add(automatic);
            fields.Controls.Add(EventField("Início manual (hora local)", date));
            var save = LauncherTheme.Button("Salvar configuração");
            save.Click += delegate
            {
                enabledValue = enabled.Checked;
                startAt = automatic.Checked ? null : (object)new DateTimeOffset(date.Value).ToUnixTimeSeconds();
                if (!automatic.Checked && item.startAt.HasValue && date.Value == DateTimeOffset.FromUnixTimeSeconds(startTime).LocalDateTime)
                    startAt = item.startAt.Value;
                if (item.state == "active" && (!enabledValue || !Object.Equals(startAt, item.startAt)) &&
                    MessageBox.Show(dialog, "Alterar a programação da edição em andamento?", dialog.Text, MessageBoxButtons.YesNo) != DialogResult.Yes) return;
                dialog.DialogResult = DialogResult.OK;
            };
            var quick = Flow(false);
            quick.Dock = DockStyle.None;
            quick.AutoSize = true;
            var startNow = LauncherTheme.Button("Iniciar agora");
            startNow.Enabled = item.state != "active";
            startNow.Click += delegate
            {
                if (MessageBox.Show(dialog, "Iniciar este evento agora?", dialog.Text, MessageBoxButtons.YesNo) != DialogResult.Yes) return;
                enabledValue = true;
                startAt = "now";
                dialog.DialogResult = DialogResult.OK;
            };
            var stop = LauncherTheme.Button("Desativar evento");
            stop.Enabled = item.enabled;
            stop.Click += delegate
            {
                if (MessageBox.Show(dialog, "Desativar este evento?", dialog.Text, MessageBoxButtons.YesNo) != DialogResult.Yes) return;
                enabledValue = false;
                startAt = item.startAt;
                dialog.DialogResult = DialogResult.OK;
            };
            quick.Controls.Add(startNow);
            quick.Controls.Add(stop);
            fields.Controls.Add(quick);
            fields.Controls.Add(EventDialogButtons(dialog, save));
            dialog.Controls.Add(fields);
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
        }
        await api.Send<object>("PATCH", EventApi, new { data.settings.revision, @event = item.@event, enabled = enabledValue, startAt });
        await LoadModerationEvents();
        Note("Configuração de " + item.name + " atualizada.");
    }

    private async Task EditDaveClub()
    {
        var data = await api.Send<ModerationEventsData>("GET", EventApi);
        using (var dialog = EventDialog("DAVE Club", 480, 165))
        {
            var fields = Flow(true);
            fields.Padding = new Padding(16);
            var enabled = EventCheck("Habilitar DAVE Club para todos", data.settings.daveClubEnabled);
            fields.Controls.Add(enabled);
            var save = LauncherTheme.Button("Salvar configuração");
            save.Click += delegate { dialog.DialogResult = DialogResult.OK; };
            fields.Controls.Add(EventDialogButtons(dialog, save));
            dialog.Controls.Add(fields);
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            await api.Send<object>("PATCH", EventApi, new { data.settings.revision, @event = "daveClub", enabled = enabled.Checked });
        }
        await LoadModerationEvents();
        Note("Configuração do DAVE Club atualizada.");
    }

    private async Task EditMap3()
    {
        var data = await api.Send<ModerationEventsData>("GET", EventApi);
        var maps = data.mapAvailability;
        if (maps == null) { Note("Aguarde a atualização do servidor."); return; }
        var enabled = data.settings.map3Enabled != false;
        using (var dialog = EventDialog("Disponibilidade do Mapa 3", 620, 250))
        {
            var fields = Flow(true);
            fields.Padding = new Padding(16);
            fields.Controls.Add(Caption(enabled ? "Mapa 3 ativo" : "Mapa 3 pausado"));
            fields.Controls.Add(Caption("Mapa 2: " + maps.map2Players + " quintais ativos · " + maps.parkedMap2 + " territórios reservados"));
            fields.Controls.Add(Caption("Mapa 3: " + maps.map3Players + " quintais ativos · " + maps.parkedMap3 + " territórios reservados"));
            var description = Caption("Os quintais e seu progresso acompanham os jogadores. Os territórios e postos avançados ficam reservados. Os jogadores afetados precisam salvar, fechar o jogo e aguardar o fim dos ataques.");
            description.MaximumSize = new Size(570, 0);
            fields.Controls.Add(description);
            var toggle = LauncherTheme.Button(enabled ? "Desativar Mapa 3" : "Reativar Mapa 3");
            toggle.Click += delegate
            {
                if (MessageBox.Show(dialog, enabled ? "Transferir temporariamente os jogadores para o Mapa 2?" : "Restaurar os territórios reservados do Mapa 3?",
                    dialog.Text, MessageBoxButtons.YesNo) == DialogResult.Yes) dialog.DialogResult = DialogResult.OK;
            };
            fields.Controls.Add(EventDialogButtons(dialog, toggle));
            dialog.Controls.Add(fields);
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
        }
        await api.Send<object>("PATCH", EventApi, new { data.settings.revision, @event = "map3", enabled = !enabled });
        await LoadModerationEvents();
        Note("Disponibilidade do Mapa 3 atualizada.");
    }

    private async Task ShowKrallenScores()
    {
        var data = await api.Send<ModerationEventsData>("GET", EventApi);
        using (var dialog = EventDialog("Caçada ao Krallen · Saque na rodada", 720, 420))
        using (var rows = LauncherTheme.PlayerList("Jogador", "Saque na rodada", "Vitórias"))
        {
            foreach (var score in data.scores)
                AddRow(rows, score, score.username + "  #" + score.id, score.loot.ToString("N0"), score.wins.ToString());
            dialog.Controls.Add(rows);
            dialog.ShowDialog(this);
        }
    }

    private async Task EditEventSettings()
    {
        var data = await api.Send<ModerationEventsData>("GET", EventApi);
        var settings = data.settings;
        var rules = data.pendingRules ?? data.currentRules;
        using (var dialog = EventDialog("Configurar a Caçada ao Krallen", 540, 400))
        {
            var fields = Flow(true);
            fields.AutoScroll = true;
            fields.Padding = new Padding(16);
            var krallenEnabled = EventCheck("Habilitar a Caçada ao Krallen", settings.krallenEnabled);
            var start = new DateTimePicker { Format = DateTimePickerFormat.Custom, CustomFormat = "dd/MM/yyyy HH:mm",
                Width = 180, Value = DateTimeOffset.FromUnixTimeSeconds(settings.krallenStartAt).LocalDateTime };
            var mr2 = EventCheck("Mapa 2", Array.IndexOf(rules.mapRooms, 2) >= 0);
            var mr3 = EventCheck("Mapa 3", Array.IndexOf(rules.mapRooms, 3) >= 0);
            var townHall = EventNumber("Nível mínimo do Centro da Cidade", 1, 10, rules.minTownHall);
            var award = EventNumber("Saque para o Krallen básico", 1, int.MaxValue - 1, rules.award);
            var upgrade = EventNumber("Saque para o Krallen fortalecido", 2, int.MaxValue, rules.upgrade);

            fields.Controls.Add(krallenEnabled);
            fields.Controls.Add(EventField("Início da caçada (hora local)", start));
            fields.Controls.Add(EventField("Mapas elegíveis", mr2, mr3));
            fields.Controls.Add(EventField(townHall.AccessibleName, townHall));
            fields.Controls.Add(EventField(award.AccessibleName, award));
            fields.Controls.Add(EventField(upgrade.AccessibleName, upgrade));
            fields.Controls.Add(Caption("Mapas, nível e metas passam a valer em " + EventDate(data.roundEnd) + "."));
            fields.Controls.Add(Caption("Ao desativar a caçada, a pontuação para. A apuração semanal continua."));
            var save = LauncherTheme.Button("Salvar configurações");
            save.Click += delegate
            {
                if ((!mr2.Checked && !mr3.Checked) || upgrade.Value <= award.Value)
                {
                    MessageBox.Show(dialog, "Selecione pelo menos um mapa e informe uma meta de fortalecimento superior à meta básica.",
                        dialog.Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }
                dialog.DialogResult = DialogResult.OK;
            };
            fields.Controls.Add(EventDialogButtons(dialog, save));
            dialog.Controls.Add(fields);
            if (dialog.ShowDialog(this) != DialogResult.OK) return;

            var maps = new List<int>();
            if (mr2.Checked) maps.Add(2);
            if (mr3.Checked) maps.Add(3);
            long startAt = start.Value == DateTimeOffset.FromUnixTimeSeconds(settings.krallenStartAt).LocalDateTime
                ? settings.krallenStartAt
                : new DateTimeOffset(start.Value.Date.AddHours(start.Value.Hour).AddMinutes(start.Value.Minute)).ToUnixTimeSeconds();
            await api.Send<object>("PATCH", EventApi, new { settings.revision, data.roundEnd, krallenEnabled = krallenEnabled.Checked,
                krallenStartAt = startAt, rules = new { mapRooms = maps, minTownHall = (int)townHall.Value,
                    award = (int)award.Value, upgrade = (int)upgrade.Value } });
        }
        await LoadModerationEvents();
        Note("Configurações da Caçada ao Krallen salvas.");
    }

    private static string EventDate(long epoch)
    {
        return DateTimeOffset.FromUnixTimeSeconds(epoch).ToLocalTime().ToString("dd/MM/yyyy HH:mm");
    }

    private static Form EventDialog(string title, int width, int height)
    {
        return new Form { Text = title, StartPosition = FormStartPosition.CenterParent, ClientSize = new Size(width, height),
            FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false, ShowInTaskbar = false,
            BackColor = LauncherTheme.Surface, ForeColor = LauncherTheme.Paper, Font = LauncherTheme.Body };
    }

    private static CheckBox EventCheck(string label, bool value)
    {
        return new CheckBox { Text = label, Checked = value, AutoSize = true, ForeColor = LauncherTheme.Paper, Margin = new Padding(3, 7, 8, 4) };
    }

    private static NumericUpDown EventNumber(string label, int min, int max, int value)
    {
        return new NumericUpDown { AccessibleName = label, Minimum = min, Maximum = max, Value = value,
            ThousandsSeparator = max >= 1000, Width = 145, BackColor = LauncherTheme.FieldFill, ForeColor = LauncherTheme.Paper };
    }

    private static FlowLayoutPanel EventField(string label, params Control[] inputs)
    {
        var row = new FlowLayoutPanel { AutoSize = true, WrapContents = false, Margin = Padding.Empty };
        var caption = Caption(label);
        caption.AutoSize = false;
        caption.Size = new Size(224, 19);
        caption.Margin = new Padding(0, 6, 0, 0);
        row.Controls.Add(caption);
        row.Controls.AddRange(inputs);
        return row;
    }

    private static FlowLayoutPanel EventDialogButtons(Form dialog, Button primary)
    {
        var buttons = new FlowLayoutPanel { AutoSize = true, WrapContents = false };
        LauncherTheme.Primary(primary);
        buttons.Controls.Add(primary);
        var cancel = LauncherTheme.Button("Cancelar");
        cancel.DialogResult = DialogResult.Cancel;
        buttons.Controls.Add(cancel);
        dialog.AcceptButton = primary;
        dialog.CancelButton = cancel;
        return buttons;
    }
}

public sealed class ModerationEventsData
{
    public MapAvailabilityData mapAvailability { get; set; }
    public EventSettingsData settings { get; set; }
    public KrallenRulesData currentRules { get; set; }
    public KrallenRulesData pendingRules { get; set; }
    public long roundEnd { get; set; }
    public bool krallenOpen { get; set; }
    public KrallenScore[] scores { get; set; }
    public CalendarEventData[] events { get; set; }
    public long now { get; set; }
}

public sealed class EventSettingsData
{
    public int revision { get; set; }
    public bool krallenEnabled { get; set; }
    public long krallenStartAt { get; set; }
    public bool daveClubEnabled { get; set; }
    public bool? map3Enabled { get; set; }
}

public sealed class MapAvailabilityData
{
    public int map2Players { get; set; }
    public int map3Players { get; set; }
    public int parkedMap2 { get; set; }
    public int parkedMap3 { get; set; }
}

public sealed class CalendarEventData
{
    public string @event { get; set; }
    public string name { get; set; }
    public string state { get; set; }
    public string recurrence { get; set; }
    public string detail { get; set; }
    public bool enabled { get; set; }
    public long? startAt { get; set; }
    public long? start { get; set; }
    public long? end { get; set; }
    public int runDays { get; set; }
}

public sealed class KrallenRulesData
{
    public int minTownHall { get; set; }
    public int[] mapRooms { get; set; }
    public int award { get; set; }
    public int upgrade { get; set; }
}

public sealed class KrallenScore
{
    public int id { get; set; }
    public string username { get; set; }
    public double loot { get; set; }
    public int wins { get; set; }
}
