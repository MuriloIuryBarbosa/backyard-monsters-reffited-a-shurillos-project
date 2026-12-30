import { action, actions, card, dateTime, element, heading, note, pageControls } from "./panel-ui.js";

const base = "moderation/infrastructure/";
const modules = { overview: "Visão geral", resources: "Recursos", docker: "Docker", storage: "Armazenamento", network: "Rede e portas",
  security: "Segurança", services: "Serviços", logs: "Logs e eventos", backups: "Backups", diagnostics: "Diagnóstico",
  history: "Histórico", alerts: "Alertas", inventory: "Inventário" };
const ranges = { "15m": "15 minutos", "1h": "1 hora", "24h": "24 horas", "7d": "7 dias", "30d": "30 dias", custom: "Personalizado" };
const series = { "host.cpu": "CPU (%)", "host.ram": "RAM (%)", "host.swap": "Swap (%)", "host.disk": "Disco (%)", "host.diskBytes": "Disco (bytes)",
  "host.inodes": "Inodes (%)", "host.iowait": "CPU I/O wait (%)", "host.steal": "CPU steal (%)", "host.load1": "Carga de 1 minuto",
  "host.load5": "Carga de 5 minutos", "host.load15": "Carga de 15 minutos", "host.rx": "Recebido (bytes/s)",
  "host.tx": "Transmitido (bytes/s)", "host.collector": "Coletor (0/1)", "host.health": "Índice de saúde",
  "security.sshFailures": "Falhas SSH", "security.sshSuccesses": "Sucessos SSH", "security.alerts": "Alertas ativos" };
const state = { ok: "Coleta disponível", current: "Atual", partial: "Coleta parcial", stale: "Dados desatualizados", unavailable: "Indisponível" };
const tones = { ok: "Saudável", attention: "Atenção", critical: "Crítico", unknown: "Indisponível" };
const missing = "Indisponível";
const display = (value) => value == null ? missing : typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) ? dateTime(value) : String(value);

function select(label, options, initial) {
  const input = element("select", { ariaLabel: label }, ...Object.entries(options).map(([value, text]) => element("option", { value }, text)));
  input.value = initial;
  return { input, field: element("label", {}, label, input) };
}

function input(label, type, properties = {}) {
  const node = element("input", { type, ...properties, ariaLabel: label });
  return { input: node, field: element("label", {}, label, node) };
}

function sortable(data, filter, open) {
  const { title, columns, rows, rowIds } = data;
  const out = element("section", { className: "infra-table" }, heading(title, "h3"));
  const body = element("tbody");
  const headers = [];
  const compare = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });
  const results = rows.map((row, index) => ({ row, id: rowIds?.[index] })).filter(({ row }) =>
    !filter || row.some((value) => display(value).toLocaleLowerCase("pt-BR").includes(filter)));
  let order = -1, asc = true, page = 1;
  const footer = element("div");
  function render() {
    const sorted = order < 0 ? results : results.toSorted((a, b) => compare.compare(display(a.row[order]), display(b.row[order])) * (asc ? 1 : -1));
    for (const [i, header] of headers.entries()) header.setAttribute("aria-sort", i === order ? asc ? "ascending" : "descending" : "none");
    const visibleRows = sorted.slice((page - 1) * 25, page * 25).map(({ row, id }) => {
      const cells = row.map((value, index) => element("td", {}, index === 0 && id ? action(display(value), () => open(id)) : display(value)));
      return element("tr", {}, ...cells);
    });
    body.replaceChildren(...visibleRows);
    footer.replaceChildren(pageControls(page, sorted.length > page * 25, (newPage) => { page = newPage; render(); }));
  }
  if (!results.length) { out.append(note(filter ? "Nenhum resultado para o filtro." : "Sem registros disponíveis.")); return out; }
  for (const [index, title] of columns.entries()) {
    const button = element("button", { type: "button", className: "infra-sort" }, title);
    button.addEventListener("click", () => { asc = index === order ? !asc : true; order = index; page = 1; render(); });
    headers.push(element("th", { scope: "col" }, button));
  }
  const scroll = element("div", { className: "table-scroll", tabIndex: 0, ariaLabel: title }, element("table", {},
    element("thead", {}, element("tr", {}, ...headers)), body));
  out.append(scroll, footer);
  render();
  return out;
}

function chart(history, label) {
  const { points, from, to, seconds } = history;
  if (!points.length) return note("Sem amostras no período selecionado.");
  const canvas = element("canvas", { width: 900, height: 230, role: "img", ariaLabel: `Histórico de ${label}. Valores na tabela de amostras.` });
  const ctx = canvas.getContext("2d");
  const axis = 48, bottom = 199, top = 15, width = canvas.width - axis - 18;
  const start = Math.min(Date.parse(from), Date.parse(points[0].time)), end = Date.parse(to);
  const maximum = Math.max(1, ...points.map((point) => point.max));
  const format = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
  const x = (point) => axis + width * (Date.parse(point.time) - start) / Math.max(1, end - start);
  const y = (value) => bottom - (bottom - top) * value / maximum;
  ctx.strokeStyle = "#56717b";
  ctx.fillStyle = "#c7d7dc";
  ctx.font = "13px sans-serif";
  for (let i = 0; i <= 4; ++i) {
    const value = i * maximum / 4;
    ctx.beginPath(); ctx.moveTo(axis, y(value)); ctx.lineTo(axis + width, y(value)); ctx.stroke();
    ctx.fillText(format.format(value), 4, y(value) + 4);
  }
  ctx.fillText(dateTime(from), axis, 224);
  const right = dateTime(to);
  ctx.fillText(right, axis + width - ctx.measureText(right).width, 224);
  ctx.strokeStyle = "#73d2b8";
  ctx.fillStyle = "#73d2b8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [index, point] of points.entries()) {
    if (!index || Date.parse(point.time) - Date.parse(points[index - 1].time) > seconds * 1100) {
      ctx.moveTo(x(point), y(point.average));
      ctx.fillRect(x(point) - 2, y(point.average) - 2, 4, 4);
    } else ctx.lineTo(x(point), y(point.average));
  }
  ctx.stroke();
  return element("section", { className: "panel panel-card infra-chart" }, heading(label, "h3"), canvas);
}

export async function infrastructureView({ api, root, run, signal }) {
  const tab = select("Módulo", modules, "overview");
  const filter = input("Filtrar tabelas", "search", { maxLength: 80 });
  const range = select("Período", ranges, "1h");
  const metric = select("Métrica", series, "host.cpu");
  const from = input("De", "datetime-local"), to = input("Até", "datetime-local");
  const source = input("Serviço", "text", { maxLength: 160 });
  const container = input("Container", "text", { maxLength: 160 });
  const query = input("Pesquisar eventos", "search", { maxLength: 80 });
  const level = select("Severidade", { "": "Todas", info: "Informação", warning: "Atenção", error: "Erro" }, "");
  const auto = input("Atualização automática", "checkbox", { checked: true });
  const title = heading("Infraestrutura");
  const status = note("Carregando…");
  status.setAttribute("role", "status");
  const output = element("div", { className: "section-stack" });
  let page = 1, details, current, historical, request = 0, loading = false;

  function params(values) {
    const fields = Object.entries(values).filter(([, value]) => value !== "" && value != null);
    return new URLSearchParams(fields).toString();
  }
  const dates = () => ({ from: from.input.value ? new Date(from.input.value).toISOString() : "", to: to.input.value ? new Date(to.input.value).toISOString() : "" });
  function controlVisibility() {
    const logs = tab.input.value === "logs";
    const history = tab.input.value === "history" && !details;
    for (const item of [source, container, query, level]) item.field.hidden = !logs;
    for (const item of [range, metric]) item.field.hidden = !history;
    for (const item of [from, to]) item.field.hidden = !(logs || (history && range.input.value === "custom"));
    back.hidden = !details;
    filter.field.hidden = logs;
  }

  function render() {
    if (!current) return;
    const { data, sources, errors, collectedAt, collectorAt, collectorStatus } = current;
    const tabId = tab.input.value;
    title.textContent = data.title ?? modules[tabId];
    status.textContent = `${state[current.status] ?? missing} · Coletor ${state[collectorStatus]?.toLowerCase() ?? missing} · Último contato ${collectorAt ? dateTime(collectorAt) : missing}`;
    const tables = [];
    if (sources.length || errors.length) {
      const info = element("details", { className: "infra-sources" }, element("summary", {}, "Fontes e horários de coleta"));
      if (collectedAt) info.append(note(`Coleta mais recente · ${dateTime(collectedAt)}`));
      for (const item of sources) info.append(note(`${item.name} · ${state[item.status]} · ${item.collectedAt ? dateTime(item.collectedAt) : missing}${item.error ? ` (${item.error})` : ""}`));
      for (const error of errors.filter((item) => !sources.some((source) => item.startsWith(`${source.id}:`)))) info.append(note(error));
      const metricsUnavailable = current.unavailable.filter((item) => item.includes("."));
      if (metricsUnavailable.length) info.append(note(`Métricas indisponíveis · ${metricsUnavailable.join(", ")}`));
      tables.push(info);
    }
    if (data.cards?.length) tables.push(element("div", { className: "infra-cards" }, ...data.cards.map((item) => {
      const tile = card(note(item.label), element("strong", {}, display(item.value)), element("small", {}, tones[item.status]));
      tile.dataset.tone = item.status;
      if (item.percent != null) tile.append(element("progress", { value: item.percent, max: 100, ariaLabel: item.label }));
      return tile;
    })));
    for (const text of data.notes ?? []) tables.push(note(text));
    if (historical?.data) {
      const history = historical.data;
      const label = metric.input.options[metric.input.selectedIndex]?.text ?? "Métrica";
      tables.push(chart(history, tabId === "overview" ? series["host.cpu"] : label));
      if (tabId === "history" && history.points.length) tables.push(sortable({ title: "Amostras", columns: ["Horário", "Média", "Mínimo", "Pico", "Amostras"],
        rows: history.points.toReversed().map((row) => [row.time, ...[row.average, row.min, row.max].map((x) => +x.toFixed(2)), row.samples]) }, "", open));
    }
    for (const table of data.tables ?? []) tables.push(sortable(table, filter.input.value.trim().toLocaleLowerCase("pt-BR"), open));
    if (details) tables.push(actions(action("Histórico do container", run(async () => {
      selectContainerMetrics(details.id); details = undefined; tab.input.value = "history"; await load();
    })), action("Eventos do container", run(async () => {
      container.input.value = details.name; details = undefined; tab.input.value = "logs"; page = 1; await load();
    }))));
    if (tabId === "logs") {
      tables.push(sortable({ title: "Eventos sanitizados", columns: ["Horário", "Serviço", "Container", "Severidade", "Evento"],
        rows: data.rows.map((row) => [row.time, row.source, row.container ?? "—", ({ info: "Informação", warning: "Atenção", error: "Erro" })[row.level], row.message]) }, "", open));
      tables.push(pageControls(page, data.hasMore, run(async (newPage) => { page = newPage; await load(); })),
        action("Exportar esta página (JSON)", () => {
          const url = URL.createObjectURL(new Blob([JSON.stringify(data.rows, null, 2)], { type: "application/json" }));
          element("a", { href: url, download: "eventos-infraestrutura.json" }).click();
          setTimeout(() => URL.revokeObjectURL(url), 500);
        }, { disabled: !data.rows.length }));
    }
    output.replaceChildren(...tables);
  }

  function selectContainerMetrics(id) {
    for (const option of [...metric.input.options]) if (option.value.startsWith("container.")) option.remove();
    for (const [key, name] of [["cpu", "CPU do container (%)"], ["ram", "RAM do container (bytes)"], ["restarts", "Reinícios do container"]]) {
      metric.input.append(element("option", { value: `container.${id}.${key}` }, name));
    }
    metric.input.value = `container.${id}.cpu`;
  }

  const open = run(async (id) => { details = { id }; await load(); });
  const back = action("Voltar aos containers", run(async () => { details = undefined; await load(); }));
  async function load() {
    const sequence = ++request, tabId = tab.input.value;
    loading = true;
    controlVisibility();
    try {
      let endpoint = tabId, timeline;
      if (details) endpoint = `docker/containers/${details.id}`;
      if (tabId === "logs") endpoint = `logs?${params({ ...dates(), source: source.input.value, container: container.input.value,
        level: level.input.value, search: query.input.value, page })}`;
      if (tabId === "history") endpoint = `metrics/history?${params({ period: range.input.value === "custom" ? "1h" : range.input.value,
        ...(range.input.value === "custom" ? dates() : {}), series: metric.input.value })}`;
      if (tabId === "overview" && !details) timeline = api(base + "metrics/history?period=1h&series=host.cpu").catch(() => null);
      const [result, graph] = await Promise.all([api(base + endpoint), timeline]);
      if (signal.aborted || sequence !== request) return;
      historical = tabId === "history" ? result : graph;
      current = result;
      if (details) details.name = result.data.title;
      render();
    } catch (error) {
      if (sequence === request && !signal.aborted) {
        status.textContent = current && error.status !== 401 && error.status !== 403 ? "A consulta falhou · exibindo a última resposta." : "A consulta falhou.";
        if (error.status === 401 || error.status === 403) { output.replaceChildren(); current = historical = undefined; auto.input.checked = false; }
        throw error;
      }
    } finally { if (sequence === request) loading = false; }
  }

  const change = run(async () => { page = 1; details = current = historical = undefined; output.replaceChildren(); await load(); });
  for (const item of [tab, metric, range]) item.input.addEventListener("change", change);
  filter.input.addEventListener("input", () => render());
  const periodChoice = element("div", { className: "infra-controls" }, range.field, metric.field, from.field, to.field, source.field, container.field, query.field, level.field);
  const refresh = action("Atualizar", run(async () => { page = 1; await load(); }));
  root.replaceChildren(title, status, element("div", { className: "infra-controls" }, tab.field, filter.field, auto.field), periodChoice,
    actions(refresh, back), output);
  const poll = setInterval(run(async () => {
    if (auto.input.checked && !document.hidden && !loading && !output.contains(document.activeElement)) await load();
  }), 30000);
  signal.addEventListener("abort", () => clearInterval(poll), { once: true });
  await run(load)();
}
