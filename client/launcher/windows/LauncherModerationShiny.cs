using System;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private const string ShinyApi = "moderation/shiny";
    private readonly Panel shinyPanel = new Panel { Dock = DockStyle.Fill };
    private readonly Label signupSummary = Caption("");
    private readonly Label distributionSummary = Caption("");
    private readonly DataGridView distributionHistory = LauncherTheme.PlayerList("Evento", "Shiny por jogador", "Receberam", "Total creditado", "Enviado em");
    private Button editSignupPromotion, stopSignupPromotion, applyDistribution;
    private SignupShinyPromotion signupPromotion;
    private ShinyDistribution pendingDistribution;

    private void BuildModerationShiny()
    {
        editSignupPromotion = AsyncButton("Criar promoção", EditSignupPromotion);
        stopSignupPromotion = AsyncButton("Encerrar promoção", StopSignupPromotion);
        var preview = AsyncButton("Preparar envio", PreviewShinyDistribution);
        applyDistribution = AsyncButton("Confirmar envio", ApplyShinyDistribution);
        LauncherTheme.Primary(editSignupPromotion);
        LauncherTheme.Primary(applyDistribution);

        var layout = new TableLayoutPanel { ColumnCount = 1, RowCount = 4, Dock = DockStyle.Fill, Padding = new Padding(10, 0, 10, 10) };
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 123));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 123));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 43));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.Controls.Add(ShinySection("Promoção de cadastro", signupSummary, editSignupPromotion, stopSignupPromotion), 0, 0);
        layout.Controls.Add(ShinySection("Envio em massa", distributionSummary, preview, applyDistribution), 0, 1);
        var historyHeader = Flow(false);
        var historyTitle = Caption("Histórico de envios · últimos 20");
        historyTitle.Font = LauncherTheme.Strong;
        historyTitle.ForeColor = LauncherTheme.Paper;
        historyHeader.Padding = Padding.Empty;
        historyHeader.Controls.Add(historyTitle);
        historyHeader.Controls.Add(AsyncButton("Atualizar", LoadModerationShiny));
        layout.Controls.Add(historyHeader, 0, 2);
        layout.Controls.Add(distributionHistory, 0, 3);
        distributionHistory.Columns[0].FillWeight = 145;
        shinyPanel.Controls.Add(layout);
        ClearModerationShiny();
    }

    private static Control ShinySection(string title, Label summary, params Control[] actions)
    {
        var card = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3,
            BackColor = LauncherTheme.Surface, Padding = new Padding(12, 7, 12, 0), Margin = new Padding(0, 0, 0, 8) };
        card.RowStyles.Add(new RowStyle(SizeType.Absolute, 24));
        card.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        card.RowStyles.Add(new RowStyle(SizeType.Absolute, 44));
        var heading = new Label { Dock = DockStyle.Fill, Text = title, Font = LauncherTheme.Strong, ForeColor = LauncherTheme.Paper };
        summary.Dock = DockStyle.Fill;
        summary.AutoSize = false;
        summary.AutoEllipsis = true;
        summary.Margin = new Padding(3, 0, 3, 1);
        var buttons = Flow(false);
        buttons.Padding = new Padding(3, 0, 0, 0);
        buttons.Controls.AddRange(actions);
        card.Controls.Add(heading, 0, 0);
        card.Controls.Add(summary, 0, 1);
        card.Controls.Add(buttons, 0, 2);
        return card;
    }

    private async Task LoadModerationShiny()
    {
        if (!Moderator) return;
        var data = await api.Send<ModerationShinyData>("GET", ShinyApi);
        signupPromotion = data.promotion;
        pendingDistribution = data.pending;
        distributionHistory.Rows.Clear();
        foreach (var item in data.history)
            AddRow(distributionHistory, item, item.eventName, item.amount.ToString("N0"),
                item.applied.GetValueOrDefault().ToString("N0") + " de " + item.eligible.ToString("N0"),
                ((long)item.applied.GetValueOrDefault() * item.amount).ToString("N0"), EventDate(item.appliedAt.Value));
        distributionHistory.ClearSelection();
        UpdateShinySummary();
        ShowModerationSurface(shinyPanel, ModerationSection.Shiny);
        Note(data.history.Length == 0 ? "Nenhum envio em massa foi concluído." : "");
    }

    private void ClearModerationShiny()
    {
        shinyPanel.Visible = false;
        signupPromotion = null;
        pendingDistribution = null;
        distributionHistory.Rows.Clear();
        UpdateShinySummary();
    }

    private bool SignupOpen { get { return signupPromotion != null && signupPromotion.state != "stopped" && signupPromotion.state != "ended"; } }

    private void UpdateShinySummary()
    {
        editSignupPromotion.Text = SignupOpen ? "Editar promoção" : "Criar promoção";
        stopSignupPromotion.Visible = SignupOpen;
        if (signupPromotion == null) signupSummary.Text = "Configure o saldo inicial promocional das novas contas e escolha quando ele será oferecido.";
        else
        {
            var promo = signupPromotion;
            string state = promo.state == "active" ? "Ativa" : promo.state == "scheduled" ? "Agendada"
                : promo.state == "full" ? "Limite atingido" : "Encerrada";
            string quota = promo.awardedCount.ToString("N0") + (promo.accountLimit.HasValue ? " de " + promo.accountLimit.Value.ToString("N0") : "") + " contas contempladas";
            signupSummary.Text = state + " · " + promo.startingBalance.ToString("N0") + " Shiny de saldo inicial · " + quota
                + Environment.NewLine + EventDate(promo.startsAt) + " até " + EventDate(promo.endsAt);
        }

        var batch = pendingDistribution;
        applyDistribution.Enabled = batch != null && batch.eligible > 0 && batch.expiresAt > DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        distributionSummary.Text = batch == null ? "Distribua Shiny em eventos a jogadores com quintal principal salvo recentemente."
            : batch.eligible == 0 ? "A prévia não encontrou destinatários elegíveis. Ajuste os critérios e prepare outro envio."
            : batch.eventName + " · " + batch.eligible.ToString("N0") + " jogadores · " + batch.amount.ToString("N0") + " Shiny por conta"
                + Environment.NewLine + "Total de " + ((long)batch.eligible * batch.amount).ToString("N0") + " Shiny · prévia válida até " + EventDate(batch.expiresAt);
    }

    private static DateTimePicker ShinyDate(string name, DateTime value)
    {
        return new DateTimePicker { AccessibleName = name, Format = DateTimePickerFormat.Custom,
            CustomFormat = "dd/MM/yyyy HH:mm", Width = 182, Value = value };
    }

    private static long ShinyEpoch(DateTimePicker field)
    {
        return new DateTimeOffset(field.Value.Date.AddHours(field.Value.Hour).AddMinutes(field.Value.Minute)).ToUnixTimeSeconds();
    }

    private async Task EditSignupPromotion()
    {
        var previous = signupPromotion;
        bool edit = SignupOpen;
        using (var dialog = EventDialog(edit ? "Editar promoção de cadastro" : "Criar promoção de cadastro", 550, 324))
        {
            var fields = Flow(true);
            fields.Padding = new Padding(15);
            var amount = EventNumber("Saldo inicial em Shiny", 1, int.MaxValue, edit ? previous.startingBalance : 5000);
            var start = ShinyDate("Início (hora local)", edit ? DateTimeOffset.FromUnixTimeSeconds(previous.startsAt).LocalDateTime : DateTime.Now);
            var end = ShinyDate("Encerramento (hora local)", edit ? DateTimeOffset.FromUnixTimeSeconds(previous.endsAt).LocalDateTime : DateTime.Now.AddDays(7));
            start.Enabled = !edit || previous.state == "scheduled";
            var limit = EventCheck("Limitar às primeiras contas", edit && previous.accountLimit.HasValue);
            var maxAccounts = EventNumber("Quantidade de contas", 1, int.MaxValue, edit && previous.accountLimit.HasValue ? previous.accountLimit.Value : 100);
            maxAccounts.Enabled = limit.Checked;
            limit.CheckedChanged += delegate { maxAccounts.Enabled = limit.Checked; };
            fields.Controls.Add(Caption("As novas contas elegíveis iniciam o primeiro quintal com este saldo."));
            fields.Controls.Add(EventField(amount.AccessibleName, amount));
            fields.Controls.Add(EventField(start.AccessibleName, start));
            fields.Controls.Add(EventField(end.AccessibleName, end));
            fields.Controls.Add(limit);
            fields.Controls.Add(EventField(maxAccounts.AccessibleName, maxAccounts));
            var save = LauncherTheme.Button(edit ? "Salvar alterações" : "Programar promoção");
            save.Click += delegate
            {
                if (ShinyEpoch(end) <= Math.Max(ShinyEpoch(start), DateTimeOffset.UtcNow.ToUnixTimeSeconds())
                    || (edit && limit.Checked && maxAccounts.Value < previous.awardedCount))
                {
                    MessageBox.Show(dialog, "O fim deve ser futuro e posterior ao início. O limite deve cobrir as contas já contempladas.",
                        dialog.Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }
                dialog.DialogResult = DialogResult.OK;
            };
            fields.Controls.Add(EventDialogButtons(dialog, save));
            dialog.Controls.Add(fields);
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            await api.Send<object>("PATCH", ShinyApi + "/signup", new { action = "save",
                id = previous == null ? null : previous.id, revision = previous == null ? 0 : previous.revision,
                startsAt = start.Enabled ? ShinyEpoch(start) : previous.startsAt, endsAt = ShinyEpoch(end),
                startingBalance = (int)amount.Value, accountLimit = limit.Checked ? (int?)maxAccounts.Value : null });
        }
        await LoadModerationShiny();
        Note("Promoção de cadastro salva.");
    }

    private async Task StopSignupPromotion()
    {
        if (!SignupOpen || !Confirm("Encerrar a promoção? As contas já contempladas mantêm o saldo reservado.")) return;
        await api.Send<object>("PATCH", ShinyApi + "/signup", new { action = "stop", signupPromotion.id, signupPromotion.revision });
        await LoadModerationShiny();
        Note("Promoção de cadastro encerrada.");
    }

    private async Task PreviewShinyDistribution()
    {
        using (var dialog = EventDialog("Preparar envio de Shiny", 550, 248))
        {
            var fields = Flow(true);
            fields.Padding = new Padding(15);
            var name = new TextBox { MaxLength = 100, AccessibleName = "Nome do evento" };
            var amount = EventNumber("Shiny por jogador", 1, int.MaxValue, 500);
            var activity = EventNumber("Quintal salvo nos últimos dias", 1, 365, 7);
            fields.Controls.Add(EventField(name.AccessibleName, LauncherTheme.Field(name, 246)));
            fields.Controls.Add(EventField(amount.AccessibleName, amount));
            fields.Controls.Add(EventField(activity.AccessibleName, activity));
            fields.Controls.Add(Caption("Contas banidas, arquivadas ou com Shiny oculto ficam fora da prévia."));
            var preview = LauncherTheme.Button("Calcular prévia");
            preview.Enabled = false;
            name.TextChanged += delegate { preview.Enabled = !string.IsNullOrWhiteSpace(name.Text); };
            preview.DialogResult = DialogResult.OK;
            fields.Controls.Add(EventDialogButtons(dialog, preview));
            dialog.Controls.Add(fields);
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            pendingDistribution = await api.Send<ShinyDistribution>("POST", ShinyApi + "/distributions",
                new { eventName = name.Text.Trim(), amount = (int)amount.Value, activeDays = (int)activity.Value });
        }
        UpdateShinySummary();
        Note(pendingDistribution.eligible == 0 ? "Nenhum jogador elegível para este envio." : "Confira a prévia e confirme para creditar o Shiny.");
    }

    private async Task ApplyShinyDistribution()
    {
        var batch = pendingDistribution;
        if (batch == null || batch.eligible == 0) return;
        if (batch.expiresAt <= DateTimeOffset.UtcNow.ToUnixTimeSeconds())
        {
            await LoadModerationShiny();
            Note("A prévia expirou. Prepare um novo envio.", true);
            return;
        }
        if (!Confirm("Enviar " + batch.amount.ToString("N0") + " Shiny a cada uma das "
            + batch.eligible.ToString("N0") + " contas elegíveis do evento “" + batch.eventName + "”?")) return;
        var result = await api.Send<ShinyDistribution>("POST", ShinyApi + "/distributions/" + batch.id + "/apply");
        pendingDistribution = null;
        UpdateShinySummary();
        await LoadModerationShiny();
        Note("Shiny creditado em " + result.applied.GetValueOrDefault().ToString("N0") + " de " + result.eligible.ToString("N0") + " contas da prévia.");
    }
}

public sealed class ModerationShinyData
{
    public SignupShinyPromotion promotion { get; set; }
    public ShinyDistribution pending { get; set; }
    public ShinyDistribution[] history { get; set; }
}

public sealed class SignupShinyPromotion
{
    public string id { get; set; }
    public int revision { get; set; }
    public long startsAt { get; set; }
    public long endsAt { get; set; }
    public int startingBalance { get; set; }
    public int? accountLimit { get; set; }
    public int awardedCount { get; set; }
    public string state { get; set; }
}

public sealed class ShinyDistribution
{
    public string id { get; set; }
    public string eventName { get; set; }
    public int amount { get; set; }
    public int activeDays { get; set; }
    public int eligible { get; set; }
    public int? applied { get; set; }
    public long expiresAt { get; set; }
    public long? appliedAt { get; set; }
}
