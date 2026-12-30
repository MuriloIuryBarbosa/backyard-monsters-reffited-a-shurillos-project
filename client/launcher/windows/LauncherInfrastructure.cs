using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Web.Script.Serialization;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed partial class LauncherForm
{
    private static readonly string[] InfraRoutes = { "overview", "resources", "docker", "storage", "network", "security", "services", "logs", "backups", "diagnostics", "history", "alerts", "inventory" };
    private static readonly string[] InfraSeries = { "host.cpu", "host.ram", "host.swap", "host.disk", "host.inodes", "host.iowait", "host.steal", "host.load1",
        "host.load5", "host.load15", "host.rx", "host.tx", "host.collector", "host.health", "security.sshFailures", "security.sshSuccesses", "security.alerts" };
    private static readonly string[] InfraRanges = { "15m", "1h", "24h", "7d", "30d" };
    private const string InfraBase = "moderation/infrastructure/";
    private readonly Panel infrastructurePanel = new Panel { Dock = DockStyle.Fill, Visible = false };
    private readonly Panel infrastructureChart = new Panel { Dock = DockStyle.Fill, BackColor = LauncherTheme.Rail, AccessibleName = "Gráfico histórico" };
    private readonly DataGridView infrastructureGrid = LauncherTheme.PlayerList();
    private readonly Timer infrastructureTimer = new Timer { Interval = 30000 };
    private readonly ComboBox infrastructureModule = Choices("Visão geral", "Recursos", "Docker", "Armazenamento", "Rede e portas", "Segurança", "Serviços",
        "Logs e eventos", "Backups", "Diagnóstico", "Histórico", "Alertas", "Inventário");
    private readonly ComboBox infrastructureRange = Choices("15 minutos", "1 hora", "24 horas", "7 dias", "30 dias", "Personalizado");
    private readonly ComboBox infrastructureMetric = Choices("CPU (%)", "RAM (%)", "Swap (%)", "Disco (%)", "Inodes (%)", "CPU I/O wait (%)", "CPU steal (%)",
        "Carga em 1 minuto", "Carga em 5 minutos", "Carga em 15 minutos", "Recepção (bytes/s)", "Transmissão (bytes/s)", "Coletor (0/1)",
        "Índice de saúde", "Falhas SSH", "Sucessos SSH", "Alertas ativos");
    private readonly ComboBox infrastructureSeverity = Choices("Todas as severidades", "Informação", "Atenção", "Erro");
    private readonly ComboBox infrastructureTable = Choices("Indicadores");
    private readonly TextBox infrastructureFilter = new TextBox { AccessibleName = "Filtrar tabela", MaxLength = 80 };
    private readonly TextBox infrastructureSearch = new TextBox { AccessibleName = "Pesquisar eventos", MaxLength = 80 };
    private readonly TextBox infrastructureSource = new TextBox { AccessibleName = "Serviço", MaxLength = 160 };
    private readonly TextBox infrastructureContainer = new TextBox { AccessibleName = "Container", MaxLength = 160 };
    private readonly DateTimePicker infrastructureFrom = InfrastructureDate("De");
    private readonly DateTimePicker infrastructureTo = InfrastructureDate("Até");
    private readonly CheckBox infrastructureAuto = new CheckBox { Text = "Automático", Checked = true, AutoSize = true, ForeColor = LauncherTheme.Paper };
    private readonly Label infrastructureStatus = Caption("");
    private readonly Label infrastructureHeading = CardTitle("Infraestrutura");
    private readonly ProgressBar infrastructureHealth = new ProgressBar { Visible = false, Maximum = 100 };
    private readonly Label infrastructurePagination = Caption("");
    private FlowLayoutPanel infrastructureOptions;
    private RowStyle infrastructureNavRow, infrastructureLayoutRow, infrastructureChartRow;
    private Button infrastructurePrevious, infrastructureNext, infrastructureExport, infrastructureBack, infrastructureOpen, infrastructureEvents, infrastructureContainerHistory;
    private bool infrastructureLoading;
    private bool infrastructureBinding;
    private int infrastructureRequest;
    private int infrastructurePage = 1;
    private string infrastructureId, infrastructureName, infrastructureMetricId;
    private InfrastructureTable[] infrastructureTables = new InfrastructureTable[0];
    private InfrastructureHistory infrastructureTimeline;
    private InfrastructureLogPage infrastructureLogs;

    private static DateTimePicker InfrastructureDate(string label)
    {
        return new DateTimePicker { AccessibleName = label, Format = DateTimePickerFormat.Custom, CustomFormat = "dd/MM HH:mm",
            Width = 135, ShowCheckBox = true, Checked = false };
    }

    private void BuildInfrastructure()
    {
        infrastructureModule.AccessibleName = "Módulo de infraestrutura";
        infrastructureRange.AccessibleName = "Período";
        infrastructureMetric.AccessibleName = "Métrica";
        infrastructureTable.AccessibleName = "Tabela de infraestrutura";
        infrastructureSeverity.AccessibleName = "Severidade";
        infrastructureRange.SelectedIndex = 1;
        infrastructureFrom.Value = DateTime.Now.AddHours(-1);
        infrastructureFrom.Checked = false;
        var top = Flow(false);
        top.Controls.AddRange(new Control[] { infrastructureModule, AsyncButton("Atualizar", () => RefreshInfrastructure(true)), infrastructureAuto, infrastructureHealth });
        infrastructureHealth.AccessibleName = "Índice de saúde";
        infrastructureOptions = Flow(false);
        infrastructureOptions.AutoScroll = true;
        var filters = Flow(false);
        filters.Controls.AddRange(new Control[] { infrastructureTable, Caption("Filtro"), LauncherTheme.Field(infrastructureFilter, 160) });
        infrastructureBack = AsyncButton("Voltar", async delegate { infrastructureId = null; await RefreshInfrastructure(true); });
        infrastructureOpen = AsyncButton("Abrir container", () => OpenSelectedContainer());
        infrastructureEvents = AsyncButton("Eventos do container", async delegate
        {
            infrastructureContainer.Text = infrastructureName ?? "";
            infrastructureId = null;
            await SelectInfrastructureModule(7);
        });
        infrastructureContainerHistory = AsyncButton("Histórico do container", async delegate
        {
            infrastructureMetricId = infrastructureId;
            infrastructureId = null;
            BuildInfrastructureMetrics();
            await SelectInfrastructureModule(10);
        });
        filters.AutoScroll = true;
        filters.Controls.AddRange(new Control[] { infrastructureOpen, infrastructureBack, infrastructureEvents, infrastructureContainerHistory });
        var nav = Flow(false);
        infrastructurePrevious = AsyncButton("Anterior", async delegate { infrastructurePage--; await RefreshInfrastructure(true); });
        infrastructureNext = AsyncButton("Próxima", async delegate { infrastructurePage++; await RefreshInfrastructure(true); });
        infrastructureExport = Button("Exportar página (JSON)", ExportInfrastructureEvents);
        nav.Controls.AddRange(new Control[] { infrastructurePrevious, infrastructurePagination, infrastructureNext, infrastructureExport });
        var header = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true };
        header.Controls.AddRange(new Control[] { infrastructureHeading, infrastructureStatus });
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 7, Padding = new Padding(9), BackColor = LauncherTheme.Surface };
        foreach (int pixels in new[] { 60, 46, 49, 45, 115, 0, 47 })
            layout.RowStyles.Add(new RowStyle(pixels == 0 ? SizeType.Percent : SizeType.Absolute, pixels == 0 ? 100 : pixels));
        infrastructureChartRow = layout.RowStyles[4];
        layout.Controls.Add(header, 0, 0);
        layout.Controls.Add(top, 0, 1);
        layout.Controls.Add(infrastructureOptions, 0, 2);
        layout.Controls.Add(filters, 0, 3);
        layout.Controls.Add(infrastructureChart, 0, 4);
        layout.Controls.Add(infrastructureGrid, 0, 5);
        layout.Controls.Add(nav, 0, 6);
        infrastructurePanel.Controls.Add(layout);
        moderationContent.Controls.Add(infrastructurePanel);
        infrastructureModule.SelectedIndexChanged += async delegate
        {
            if (infrastructureBinding) return;
            infrastructureId = null;
            infrastructurePage = 1;
            ClearInfrastructureResults();
            await Perform(() => RefreshInfrastructure(true));
        };
        infrastructureRange.SelectedIndexChanged += async delegate { await Perform(() => RefreshInfrastructure(true)); };
        infrastructureMetric.SelectedIndexChanged += async delegate { if (!infrastructureBinding) await Perform(() => RefreshInfrastructure(true)); };
        infrastructureTable.SelectedIndexChanged += delegate { if (!infrastructureBinding) RenderInfrastructureTable(); };
        infrastructureFilter.TextChanged += delegate { RenderInfrastructureTable(); };
        infrastructureGrid.SelectionChanged += delegate { infrastructureOpen.Enabled = Selected<string>(infrastructureGrid) != null; };
        infrastructureGrid.CellDoubleClick += async delegate { await Perform(OpenSelectedContainer); };
        infrastructureChart.Paint += DrawInfrastructureChart;
        infrastructureTimer.Tick += async delegate
        {
            if (infrastructureAuto.Checked && currentView == modTab && infrastructurePanel.Visible && !busy && WindowState != FormWindowState.Minimized)
                await RefreshInfrastructure(false);
        };
        infrastructureTimer.Start();
    }

    private void ResetInfrastructure()
    {
        infrastructureRequest++;
        infrastructureLoading = false;
        infrastructureId = infrastructureName = infrastructureMetricId = null;
        infrastructurePage = 1;
        infrastructurePanel.Visible = false;
        if (infrastructureNavRow == null) return;
        infrastructureNavRow.Height = CanManageRoles ? 36 : 0;
        infrastructureLayoutRow.Height = CanManageRoles ? 168 : 132;
        moderationSections[ModerationSection.Infrastructure].Visible = CanManageRoles;
        infrastructureStatus.Text = "";
        infrastructureSearch.Clear();
        infrastructureSource.Clear();
        infrastructureContainer.Clear();
        infrastructureFilter.Clear();
        ClearInfrastructureResults();
        BuildInfrastructureMetrics();
    }

    private void BuildInfrastructureMetrics()
    {
        infrastructureBinding = true;
        while (infrastructureMetric.Items.Count > InfraSeries.Length) infrastructureMetric.Items.RemoveAt(infrastructureMetric.Items.Count - 1);
        if (infrastructureMetricId != null)
        {
            infrastructureMetric.Items.AddRange(new object[] { "CPU do container (%)", "RAM do container (bytes)", "Reinícios do container" });
            infrastructureMetric.SelectedIndex = InfraSeries.Length;
        }
        else infrastructureMetric.SelectedIndex = 0;
        infrastructureBinding = false;
    }

    private async Task OpenInfrastructure()
    {
        if (!CanManageRoles) return;
        ShowModerationSurface(infrastructurePanel, ModerationSection.Infrastructure);
        await SelectInfrastructureModule(0);
    }

    private async Task SelectInfrastructureModule(int index)
    {
        infrastructureBinding = true;
        infrastructureModule.SelectedIndex = index;
        infrastructureBinding = false;
        infrastructurePage = 1;
        ClearInfrastructureResults();
        await RefreshInfrastructure(true);
    }

    private void ClearInfrastructureResults()
    {
        infrastructureLogs = null;
        infrastructureTimeline = null;
        infrastructureTables = new InfrastructureTable[0];
        UpdateInfrastructureTables();
        infrastructureChart.Invalidate();
    }

    private async Task OpenSelectedContainer()
    {
        var id = Selected<string>(infrastructureGrid);
        if (id == null) return;
        infrastructureId = id;
        ClearInfrastructureResults();
        await RefreshInfrastructure(true);
    }

    private static string InfraQuery(params string[] terms)
    {
        var items = new List<string>();
        for (int i = 0; i + 1 < terms.Length; i += 2)
            if (!string.IsNullOrWhiteSpace(terms[i + 1])) items.Add(terms[i] + "=" + Uri.EscapeDataString(terms[i + 1].Trim()));
        return items.Count == 0 ? "" : "?" + string.Join("&", items);
    }

    private static string SelectedDate(DateTimePicker control) { return control.Checked ? control.Value.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ") : null; }

    private void ConfigureInfrastructureOptions(string route)
    {
        infrastructureOptions.Controls.Clear();
        bool history = infrastructureId == null && route == "history", logs = route == "logs";
        if (history) infrastructureOptions.Controls.AddRange(new Control[] { infrastructureRange, infrastructureMetric });
        if (logs) infrastructureOptions.Controls.AddRange(new Control[] { infrastructureSeverity, Caption("Serviço"), LauncherTheme.Field(infrastructureSource, 95),
            Caption("Container"), LauncherTheme.Field(infrastructureContainer, 110), Caption("Busca"), LauncherTheme.Field(infrastructureSearch, 110) });
        if (logs || history && infrastructureRange.SelectedIndex == InfraRanges.Length)
            infrastructureOptions.Controls.AddRange(new Control[] { Caption("De"), infrastructureFrom, Caption("Até"), infrastructureTo });
        infrastructureBack.Visible = infrastructureEvents.Visible = infrastructureContainerHistory.Visible = infrastructureId != null;
        infrastructureOpen.Visible = infrastructureId == null && route == "docker";
        infrastructureChartRow.Height = history || route == "overview" ? 115 : 0;
        infrastructurePrevious.Visible = infrastructureNext.Visible = infrastructureExport.Visible = infrastructurePagination.Visible = logs;
    }

    private async Task RefreshInfrastructure(bool manual)
    {
        if (infrastructureLoading || !CanManageRoles || !UiActive) return;
        infrastructureLoading = true;
        int request = ++infrastructureRequest;
        string route = InfraRoutes[infrastructureModule.SelectedIndex];
        if (manual) { ConfigureInfrastructureOptions(route); infrastructureStatus.Text = "Carregando…"; }
        try
        {
            if (route == "history")
            {
                int selected = infrastructureMetric.SelectedIndex;
                string series = selected < InfraSeries.Length ? InfraSeries[selected] : "container." + infrastructureMetricId + "." + new[] { "cpu", "ram", "restarts" }[selected - InfraSeries.Length];
                bool custom = infrastructureRange.SelectedIndex == InfraRanges.Length;
                string query = InfraQuery("period", custom ? "1h" : InfraRanges[infrastructureRange.SelectedIndex], "series", series,
                    "from", custom ? SelectedDate(infrastructureFrom) : null, "to", custom ? SelectedDate(infrastructureTo) : null);
                var result = await api.Send<InfrastructureEnvelope<InfrastructureHistory>>("GET", InfraBase + "metrics/history" + query, null, closing.Token);
                if (!InfrastructureCurrent(request)) return;
                ApplyInfrastructureStatus("Histórico", result);
                infrastructureTimeline = result.data;
                infrastructureTables = new[] { new InfrastructureTable { title = "Amostras", columns = new[] { "Horário", "Média", "Mínimo", "Pico", "Amostras" },
                    rows = result.data.points.Reverse().Select(row => new object[] { row.time, row.average, row.min, row.max, row.samples }).ToArray() } };
            }
            else if (route == "logs")
            {
                string query = InfraQuery("page", infrastructurePage.ToString(CultureInfo.InvariantCulture), "source", infrastructureSource.Text,
                    "container", infrastructureContainer.Text, "search", infrastructureSearch.Text,
                    "level", new[] { "", "info", "warning", "error" }[infrastructureSeverity.SelectedIndex], "from", SelectedDate(infrastructureFrom), "to", SelectedDate(infrastructureTo));
                var result = await api.Send<InfrastructureEnvelope<InfrastructureLogPage>>("GET", InfraBase + "logs" + query, null, closing.Token);
                if (!InfrastructureCurrent(request)) return;
                ApplyInfrastructureStatus("Logs e eventos", result);
                infrastructureLogs = result.data;
                infrastructureTables = new[] { new InfrastructureTable { title = "Eventos sanitizados", columns = new[] { "Horário", "Serviço", "Container", "Severidade", "Evento" },
                    rows = result.data.rows.Select(row => new object[] { row.time, row.source, row.container ?? "—", row.level == "error" ? "Erro" : row.level == "warning" ? "Atenção" : "Informação", row.message }).ToArray() } };
                infrastructurePrevious.Enabled = infrastructurePage > 1;
                infrastructureNext.Enabled = result.data.hasMore;
                infrastructureExport.Enabled = result.data.rows.Length > 0;
                infrastructurePagination.Text = "Página " + infrastructurePage;
            }
            else
            {
                string endpoint = infrastructureId == null ? route : "docker/containers/" + infrastructureId;
                var result = await api.Send<InfrastructureEnvelope<InfrastructureView>>("GET", InfraBase + endpoint, null, closing.Token);
                if (!InfrastructureCurrent(request)) return;
                ApplyInfrastructureStatus(result.data.title, result);
                if (infrastructureId != null) infrastructureName = result.data.title;
                var tables = new List<InfrastructureTable>();
                if (result.data.cards.Length > 0)
                    tables.Add(new InfrastructureTable { title = "Indicadores", columns = new[] { "Indicador", "Valor", "Estado" },
                        rows = result.data.cards.Select(item => new[] { item.label, item.value, InfraTone(item.status) }).ToArray() });
                tables.AddRange(result.data.tables);
                if (result.sources != null && result.sources.Length > 0)
                    tables.Add(new InfrastructureTable { title = "Fontes da coleta", columns = new[] { "Fonte", "Estado", "Coletado em", "Falha" },
                        rows = result.sources.Select(item => new object[] { item.name, InfraState(item.status), item.collectedAt, item.error ?? "—" }).ToArray() });
                if (result.data.notes.Length > 0) tables.Add(new InfrastructureTable { title = "Notas", columns = new[] { "Informação" }, rows = result.data.notes.Select(text => new object[] { text }).ToArray() });
                var index = result.data.cards.FirstOrDefault(item => item.label == "Índice de saúde");
                infrastructureHealth.Visible = index != null && index.percent.HasValue;
                if (infrastructureHealth.Visible) infrastructureHealth.Value = Math.Min(100, Math.Max(0, (int)index.percent.Value));
                infrastructureTables = tables.ToArray();
                if (route == "overview")
                {
                    try
                    {
                        var graph = await api.Send<InfrastructureEnvelope<InfrastructureHistory>>("GET", InfraBase + "metrics/history?period=1h&series=host.cpu", null, closing.Token);
                        if (InfrastructureCurrent(request)) infrastructureTimeline = graph.data;
                    }
                    catch (AccountApiException error) { if (error.Status == HttpStatusCode.Unauthorized || error.Status == HttpStatusCode.Forbidden) throw; }
                }
            }
            if (!InfrastructureCurrent(request)) return;
            if (route != "overview" && route != "diagnostics") infrastructureHealth.Visible = false;
            UpdateInfrastructureTables();
            infrastructureChart.Invalidate();
        }
        catch (AccountApiException error)
        {
            if (!InfrastructureCurrent(request)) return;
            if (error.Status == HttpStatusCode.Unauthorized || error.Status == HttpStatusCode.Forbidden) ClearInfrastructureResults();
            infrastructureStatus.Text = error.Message;
            if (error.Status == HttpStatusCode.Unauthorized) SetAccount(null);
        }
        catch (Exception error)
        {
            if (InfrastructureCurrent(request)) infrastructureStatus.Text = "Falha na consulta. A última resposta, se disponível, está desatualizada.";
            if (manual) LauncherDiagnostics.Record(error);
        }
        finally { if (request == infrastructureRequest) infrastructureLoading = false; }
    }

    private bool InfrastructureCurrent(int request) { return UiActive && CanManageRoles && request == infrastructureRequest; }

    private void ApplyInfrastructureStatus<T>(string title, InfrastructureEnvelope<T> result)
    {
        infrastructureHeading.Text = title;
        infrastructureStatus.Text = InfraState(result.status) + " · Coletor " + InfraState(result.collectorStatus).ToLowerInvariant() + " · Último contato " + InfraText(result.collectorAt);
    }

    private static string InfraState(string state)
    {
        switch (state) { case "ok": case "current": return "Atual"; case "stale": return "Desatualizado"; case "partial": return "Parcial"; default: return "Indisponível"; }
    }

    private static string InfraTone(string state)
    {
        switch (state) { case "ok": return "Saudável"; case "attention": return "Atenção"; case "critical": return "Crítico"; default: return "Indisponível"; }
    }

    private static string InfraText(object value)
    {
        if (value == null) return "Indisponível";
        var text = value as string;
        DateTimeOffset date;
        if (text != null && text.Length > 16 && text[4] == '-' && text[10] == 'T' && DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out date))
            return date.ToLocalTime().ToString("dd/MM/yyyy HH:mm");
        if (value is double) return ((double)value).ToString("N2");
        return Convert.ToString(value, CultureInfo.CurrentCulture);
    }

    private void UpdateInfrastructureTables()
    {
        string selected = infrastructureTable.SelectedItem as string;
        infrastructureBinding = true;
        infrastructureTable.Items.Clear();
        infrastructureTable.Items.AddRange(infrastructureTables.Select(item => (object)item.title).ToArray());
        int index = Array.FindIndex(infrastructureTables, item => item.title == selected);
        if (infrastructureTables.Length > 0) infrastructureTable.SelectedIndex = Math.Max(0, index);
        infrastructureBinding = false;
        RenderInfrastructureTable();
    }

    private void RenderInfrastructureTable()
    {
        infrastructureGrid.Rows.Clear();
        infrastructureGrid.Columns.Clear();
        int index = infrastructureTable.SelectedIndex;
        if (index < 0 || index >= infrastructureTables.Length) return;
        var table = infrastructureTables[index];
        infrastructureGrid.AutoSizeColumnsMode = table.columns.Length > 4 ? DataGridViewAutoSizeColumnsMode.None : DataGridViewAutoSizeColumnsMode.Fill;
        foreach (var column in table.columns) infrastructureGrid.Columns.Add(new DataGridViewTextBoxColumn { HeaderText = column, Width = 160,
            SortMode = DataGridViewColumnSortMode.Automatic });
        string search = infrastructureFilter.Text.Trim();
        for (int i = 0; i < table.rows.Length; i++)
        {
            var row = table.rows[i].Select(InfraText).ToArray();
            if (search.Length == 0 || row.Any(value => value.IndexOf(search, StringComparison.CurrentCultureIgnoreCase) >= 0))
                AddRow(infrastructureGrid, table.rowIds != null && i < table.rowIds.Length ? table.rowIds[i] : null, row);
        }
        if (infrastructureGrid.Rows.Count == 0) AddRow(infrastructureGrid, null, "Sem registros disponíveis");
    }

    private void DrawInfrastructureChart(object sender, PaintEventArgs e)
    {
        var data = infrastructureTimeline;
        if (data == null || data.points.Length == 0)
        {
            TextRenderer.DrawText(e.Graphics, "Sem amostras disponíveis", LauncherTheme.Small, new Point(12, 12), LauncherTheme.Muted);
            return;
        }
        var bounds = infrastructureChart.ClientRectangle;
        int width = bounds.Width - 71, height = bounds.Height - 34;
        if (width <= 0 || height <= 0) return;
        double max = Math.Max(1, data.points.Max(point => point.max));
        var start = DateTimeOffset.Parse(data.from, CultureInfo.InvariantCulture);
        var end = DateTimeOffset.Parse(data.to, CultureInfo.InvariantCulture);
        using (var guides = new Pen(LauncherTheme.Line))
        using (var stroke = new Pen(LauncherTheme.Accent, 2))
        {
            for (int i = 0; i <= 2; i++)
            {
                int y = 10 + height * i / 2;
                e.Graphics.DrawLine(guides, 61, y, 61 + width, y);
                TextRenderer.DrawText(e.Graphics, (max * (2 - i) / 2).ToString("G4"), LauncherTheme.Small, new Point(3, y - 4), LauncherTheme.Muted);
            }
            InfrastructurePoint previous = null;
            PointF last = PointF.Empty;
            foreach (var row in data.points)
            {
                var when = DateTimeOffset.Parse(row.time, CultureInfo.InvariantCulture);
                var point = new PointF(61 + width * (float)Math.Max(0, (when - start).TotalSeconds / (end - start).TotalSeconds),
                    10 + height * (float)(1 - row.average / max));
                if (previous != null && (when - DateTimeOffset.Parse(previous.time, CultureInfo.InvariantCulture)).TotalSeconds <= data.seconds * 1.1)
                    e.Graphics.DrawLine(stroke, last, point);
                else e.Graphics.DrawEllipse(stroke, point.X - 1, point.Y - 1, 2, 2);
                previous = row;
                last = point;
            }
        }
        TextRenderer.DrawText(e.Graphics, InfraRoutes[infrastructureModule.SelectedIndex] == "overview" ? "CPU · última hora" : infrastructureMetric.Text,
            LauncherTheme.Small, new Point(65, bounds.Height - 20), LauncherTheme.Muted);
    }

    private void ExportInfrastructureEvents()
    {
        if (!CanManageRoles || infrastructureLogs == null || infrastructureLogs.rows.Length == 0) return;
        using (var dialog = new SaveFileDialog { Filter = "JSON (*.json)|*.json", FileName = "eventos-infraestrutura.json" })
        {
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            try { File.WriteAllText(dialog.FileName, new JavaScriptSerializer().Serialize(infrastructureLogs.rows)); }
            catch (IOException) { Note("Não foi possível gravar o arquivo.", true); }
            catch (UnauthorizedAccessException) { Note("Sem acesso para gravar neste local.", true); }
        }
    }
}

public sealed class InfrastructureEnvelope<T>
{
    public T data { get; set; }
    public string status { get; set; }
    public string collectorStatus { get; set; }
    public string collectorAt { get; set; }
    public InfrastructureSource[] sources { get; set; }
}

public sealed class InfrastructureSource
{
    public string name { get; set; }
    public string status { get; set; }
    public string collectedAt { get; set; }
    public string error { get; set; }
}

public sealed class InfrastructureView
{
    public string title { get; set; }
    public string[] notes { get; set; }
    public InfrastructureCard[] cards { get; set; }
    public InfrastructureTable[] tables { get; set; }
}

public sealed class InfrastructureCard
{
    public string label { get; set; }
    public object value { get; set; }
    public string status { get; set; }
    public double? percent { get; set; }
}

public sealed class InfrastructureTable
{
    public string title { get; set; }
    public string[] columns { get; set; }
    public object[][] rows { get; set; }
    public string[] rowIds { get; set; }
}

public sealed class InfrastructureHistory
{
    public string from { get; set; }
    public string to { get; set; }
    public int seconds { get; set; }
    public InfrastructurePoint[] points { get; set; }
}

public sealed class InfrastructurePoint
{
    public string time { get; set; }
    public double average { get; set; }
    public double min { get; set; }
    public double max { get; set; }
    public int samples { get; set; }
}

public sealed class InfrastructureLogPage
{
    public InfrastructureLog[] rows { get; set; }
    public bool hasMore { get; set; }
}

public sealed class InfrastructureLog
{
    public string time { get; set; }
    public string source { get; set; }
    public string container { get; set; }
    public string level { get; set; }
    public string message { get; set; }
}
