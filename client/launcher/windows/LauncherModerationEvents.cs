using System;
using System.Collections.Generic;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private const string EventApi = "moderation/events";
    private readonly Panel eventsPanel = new Panel { Dock = DockStyle.Fill };
    private readonly DataGridView eventRows = LauncherTheme.PlayerList("Jogador", "Saque na rodada", "Vitórias");
    private readonly Label eventStatus = Caption("");
    private void BuildModerationEvents()
    {
        var sections = Flow(false);
        sections.Controls.Add(AsyncButton("Configurar caçada", EditEventSettings));
        sections.Controls.Add(AsyncButton("Atualizar", LoadModerationEvents));
        var actions = Flow(false);
        actions.Controls.Add(eventStatus);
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
        foreach (var score in events.scores)
            AddRow(eventRows, score, score.username + "  #" + score.id, score.loot.ToString("N0"), score.wins.ToString());
        string status = events.krallenOpen ? "Caçada ativa"
            : events.settings.krallenEnabled ? "Início em " + EventDate(events.settings.krallenStartAt) : "Caçada desativada";
        eventStatus.Text = status + "  ·  Fim da rodada " + EventDate(events.roundEnd)
            + (events.pendingRules != null ? "  ·  Novas regras programadas" : "");
        eventRows.ClearSelection();
        ClearModerationDatabase();
        modPlayers.Visible = false;
        eventsPanel.Visible = true;
        eventsPanel.BringToFront();
        Note(eventRows.Rows.Count == 0 ? "Ainda não há saques registrados nesta rodada." : "");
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
    public EventSettingsData settings { get; set; }
    public KrallenRulesData currentRules { get; set; }
    public KrallenRulesData pendingRules { get; set; }
    public long roundEnd { get; set; }
    public bool krallenOpen { get; set; }
    public KrallenScore[] scores { get; set; }
}

public sealed class EventSettingsData
{
    public int revision { get; set; }
    public bool krallenEnabled { get; set; }
    public long krallenStartAt { get; set; }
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
