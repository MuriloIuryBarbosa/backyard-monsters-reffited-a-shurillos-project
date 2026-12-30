import { action, actions, card, choices, dateTime, element, epoch, field, form, heading, localInput,
  note, number, pageControls, yardName } from "./panel-ui.js";
import { carouselManagement } from "./panel-carousel-editor.js?v=2";
import { infrastructureView } from "./panel-infrastructure.js?v=1";

async function database({ api, root, run }) {
  const metric = (title, total, details) => card(heading(title, "h3"),
    element("strong", { className: "moderation-metric" }, number(total)),
    ...details.map(([label, value]) => note(`${label}: ${number(value)}`)));
  async function load() {
    const { accounts, yards, gifts } = await api("moderation/database");
    root.replaceChildren(heading("Visão geral da VPS"), action("Atualizar", run(load)),
      element("div", { className: "moderation-overview" },
        metric("Contas cadastradas", accounts.registered, [["Arquivadas", accounts.archived], ["Banidas", accounts.banned], ["Moderadores ativos", accounts.moderators]]),
        metric("Quintais principais", yards.main, [["Postos avançados", yards.outposts], ["Inferno", yards.inferno]]),
        metric("Presentes enviados", gifts.sent, [["Resgatados", gifts.claimed], ["Pendentes", gifts.sent - gifts.claimed]])));
  }
  await load();
}

function paginated(title, endpoint, empty, row) {
  return async (context) => {
    const { api, root, run } = context;
    async function load(page = 1) {
      const data = await api(endpoint + "?page=" + page);
      root.replaceChildren(heading(title), action("Atualizar", run(() => load(page))),
        ...(data.rows.length ? data.rows.map((entry) => row(entry, context, () => load(page))) : [note(empty)]),
        pageControls(page, data.hasMore, run(load)));
    }
    await load();
  };
}

const yards = paginated("Quintais da VPS", "moderation/database/yards", "Nenhum quintal encontrado.", (row) =>
  card(heading(row.owner, "h3"), note(`#${row.id} · ${yardName(row.type)} · Nível ${row.level} · Mapa ${row.mapVersion}`),
    note("Último salvamento · " + dateTime(row.savedAt))));

const gifts = paginated("Presentes na VPS", "moderation/database/gifts", "Nenhum presente registrado.", (row) =>
  card(heading(`${row.sender} enviou para ${row.recipient}`, "h3"), note(`#${row.id} · ${dateTime(row.sentAt)}`),
    note(row.claimedAt ? "Resgatado em " + dateTime(row.claimedAt) : "Aguardando resgate")));

async function alliances({ api, root, run, signal }) {
  const tables = { alliances: "Alianças", members: "Membros", stats: "Estatísticas", invites: "Convites",
    relationships: "Relações", powerups: "Poderes", messages: "Mensagens e eventos" };
  let latest = 0;

  async function load(table = "alliances", page = 1, search = "") {
    const request = ++latest;
    const params = new URLSearchParams({ table, page, search });
    const { columns, rows, hasMore } = await api("moderation/database/alliances?" + params);
    if (signal.aborted || request !== latest) return;

    const filter = form([field("Nome ou ID da aliança", "search", "search", { maxLength: 60, value: search, required: false })],
      "Buscar", run(({ search }) => load(table, 1, search.trim())));
    filter.classList.add("alliance-search");
    const result = element("div", { className: "panel table-scroll alliance-table", tabIndex: 0 },
      element("table", {},
        element("thead", {}, element("tr", {}, ...columns.map((column) => element("th", { scope: "col" }, column)))),
        element("tbody", {}, ...rows.map((row) => element("tr", {}, ...row.map((value) => element("td", {}, value ?? "—")))))));
    result.setAttribute("aria-label", tables[table]);

    root.replaceChildren(heading("Alianças"),
      choices(tables, table, run((next) => load(next, 1, search))),
      filter,
      action("Atualizar", run(() => load(table, page, search))),
      ...(rows.length ? [result] : [note("Nenhum registro encontrado.")]),
      pageControls(page, hasMore, run((next) => load(table, next, search))));
  }

  await load();
}

const fans = paginated("Verificações Fan-Tástico", "moderation/fan-quest", "Nenhuma verificação pendente.",
  (request, { api, run, feedback }, reload) =>
    form([heading(`${request.player} · @${request.handle}`, "h3"),
      field("Código recebido no TikTok", "text", "code", { maxLength: 36, minLength: 36, autocomplete: "off" })],
    "Confirmar seguidor", run(async ({ code }) => {
      if (!window.confirm(`@${request.handle} segue @shurillo e enviou este código?`)) return;
      await api(`moderation/fan-quest/${request.id}/approve`, "POST", { code: code.trim() });
      await reload();
      feedback("Missão Fan-Tástico confirmada para " + request.player + ".");
    })));

async function krallen({ api, root, run, feedback }) {
  const route = "moderation/events";
  async function load() {
    const { settings, roundEnd, currentRules, pendingRules, krallenOpen, scores } = await api(route);
    const rules = pendingRules ?? currentRules;
    root.replaceChildren(heading("Caçada ao Krallen"),
      note(krallenOpen ? "Evento aberto" : "Evento fechado"),
      note("A rodada atual termina em " + dateTime(roundEnd) + "."),
      note(`Regra atual · Centro da Cidade ${currentRules.minTownHall} · Mapas ${currentRules.mapRooms.join(", ")} · Metas ${number(currentRules.award)} / ${number(currentRules.upgrade)}`),
      note("As regras de saque e participação editadas valem a partir da próxima rodada."),
      form([
        field("Evento habilitado", "checkbox", "enabled", { checked: settings.krallenEnabled, required: false }),
        field("Início do evento (horário local)", "datetime-local", "starts", { value: localInput(settings.krallenStartAt) }),
        field("Centro da Cidade mínimo", "number", "level", { min: 1, max: 10, value: rules.minTownHall }),
        ...[2, 3].map((map) => field("Mapa " + map, "checkbox", "map" + map, { required: false, checked: rules.mapRooms.includes(map) })),
        field("Saque para desbloquear", "number", "award", { min: 1, max: 2147483646, value: rules.award }),
        field("Saque para evoluir", "number", "upgrade", { min: 2, max: 2147483647, value: rules.upgrade }),
      ], "Salvar configuração", run(async (data) => {
        const mapRooms = [2, 3].filter((map) => data["map" + map]);
        if (!mapRooms.length) throw new Error("Selecione ao menos um mapa.");
        await api(route, "PATCH", {
          revision: settings.revision, roundEnd, krallenEnabled: Boolean(data.enabled), krallenStartAt: epoch(data.starts),
          rules: { minTownHall: Number(data.level), mapRooms, award: Number(data.award), upgrade: Number(data.upgrade) },
        });
        await load();
        feedback("Configuração do Krallen atualizada.");
      })),
      action("Atualizar", run(load)), heading("Saque na rodada", "h3"),
      ...(scores.length ? scores.map((score) => card(element("strong", {}, score.username),
        note(`${number(score.loot)} recursos · ${number(score.wins)} vitórias`))) : [note("Nenhuma pontuação registrada.")]));
  }
  await load();
}

const eventStates = { active: "Em andamento", countdown: "Contagem regressiva", scheduled: "Agendado",
  disabled: "Desativado", ended: "Encerrado", closing: "Em encerramento", waiting: "Sem data", blocked: "Aguardando outra invasão" };
const eventRecurrences = { weekly: "Semanal", annual: "Anual", calendar: "Calendário mensal", manual: "Manual" };

async function calendar({ api, root, run, feedback }) {
  const route = "moderation/events";
  let selected;
  async function load(focusEditor = false) {
    const data = await api(route);
    const event = data.events.find(item => item.event === selected);
    async function save(item, enabled, startAt) {
      await api(route, "PATCH", { revision: data.settings.revision, event: item.event, enabled, startAt });
      await load();
      feedback("Configuração de " + item.name + " atualizada.");
    }
    const columns = ["Evento", "Situação", "Programação", "Início", "Término", ""];
    const table = element("div", { className: "panel table-scroll alliance-table", tabIndex: 0 },
      element("table", {}, element("thead", {}, element("tr", {}, ...columns.map(label => element("th", { scope: "col" }, label)))),
        element("tbody", {}, ...data.events.map(item => element("tr", {},
          element("td", {}, item.name), element("td", {}, element("strong", {}, eventStates[item.state])),
          element("td", {}, item.startAt !== null ? "Manual" : eventRecurrences[item.recurrence]),
          element("td", {}, dateTime(item.start)), element("td", {}, dateTime(item.end)),
          element("td", {}, action("Configurar", run(async () => { selected = item.event; await load(true); }))))))));
    table.setAttribute("aria-label", "Calendário de eventos");
    table.querySelector("table").setAttribute("aria-label", "Calendário de eventos");
    const detail = [];
    if (event) {
      const automatic = event.startAt === null && event.recurrence !== "manual";
      const manualDate = event.startAt ?? Math.max(data.now + 60, event.start ?? 0);
      const editor = form([
        heading(event.name, "h3"),
        note(`${eventStates[event.state]} · Duração de ${event.runDays} dias · ${eventRecurrences[event.recurrence]}`),
        ...(event.detail ? [note(event.detail)] : []),
        field("Evento habilitado", "checkbox", "enabled", { checked: event.enabled, required: false }),
        ...(event.recurrence === "manual" ? [] : [field("Usar programação automática", "checkbox", "automatic", { checked: automatic, required: false })]),
        field("Início da edição manual (horário local)", "datetime-local", "startAt", { value: localInput(manualDate), disabled: automatic }),
      ], "Salvar configuração", run(async values => {
        const enabled = Boolean(values.enabled);
        const startAt = values.automatic ? null : values.startAt === localInput(manualDate) && event.startAt !== null ? event.startAt : epoch(values.startAt);
        if (event.state === "active" && (!enabled || startAt !== event.startAt) && !window.confirm("Alterar a programação da edição em andamento?")) return;
        await save(event, enabled, startAt);
      }));
      if (editor.elements.automatic) editor.elements.automatic.addEventListener("change", () => {
        editor.elements.startAt.disabled = editor.elements.automatic.checked;
      });
      detail.push(editor, actions(
        action("Iniciar agora", run(async () => {
          if (window.confirm("Iniciar " + event.name + " agora?")) await save(event, true, "now");
        }), { disabled: event.state === "active" }),
        action("Desativar evento", run(async () => {
          if (window.confirm("Desativar " + event.name + "?")) await save(event, false, event.startAt);
        }), { disabled: !event.enabled }),
        ...(event.recurrence !== "manual" && event.startAt !== null ? [action("Retomar programação automática", run(async () => {
          if (window.confirm("Retomar a programação automática de " + event.name + "?")) await save(event, true, null);
        }))] : [])));
    }
    root.replaceChildren(heading("Calendário de eventos", "h3"), note("Selecione um evento para configurar sua disponibilidade e programação. Os horários são exibidos no seu fuso local."),
      action("Atualizar", run(load)), table, ...detail);
    if (focusEditor && detail.length) {
      detail[0].tabIndex = -1;
      detail[0].focus();
    }
  }
  await load();
}

async function daveClub({ api, root, run, feedback }) {
  const route = "moderation/events";
  async function load() {
    const { settings } = await api(route);
    root.replaceChildren(heading("DAVE Club", "h3"), note(settings.daveClubEnabled ? "Disponível para todos os jogadores" : "Desativado"),
      form([field("Habilitar DAVE Club para todos", "checkbox", "enabled", { checked: settings.daveClubEnabled, required: false })],
        "Salvar configuração", run(async values => {
          await api(route, "PATCH", { revision: settings.revision, event: "daveClub", enabled: Boolean(values.enabled) });
          await load();
          feedback("Configuração do DAVE Club atualizada.");
        })));
  }
  await load();
}

async function eventManagement(context, initial = "calendar") {
  const { root, run } = context;
  const views = { calendar, krallen, daveClub, map3 };
  async function show(section) {
    const host = element("div", { className: "section-stack" }, note("Carregando…"));
    root.replaceChildren(heading("Eventos"), choices({ calendar: "Calendário", krallen: "Caçada ao Krallen", daveClub: "DAVE Club", map3: "Mapa 3" }, section, run(show)), host);
    await views[section]({ ...context, root: host });
  }
  await show(initial);
}

async function map3({ api, root, run, feedback }) {
  const route = "moderation/events";
  async function load() {
    const { settings, mapAvailability: maps } = await api(route);
    const enabled = settings.map3Enabled !== false;
    root.replaceChildren(heading("Disponibilidade do Mapa 3", "h3"),
      note(enabled ? "Mapa 3 ativo" : "Mapa 3 pausado"),
      note(`Mapa 2 — ${number(maps.map2Players)} quintais ativos, ${number(maps.parkedMap2)} territórios reservados`),
      note(`Mapa 3 — ${number(maps.map3Players)} quintais ativos, ${number(maps.parkedMap3)} territórios reservados`),
      note("Os quintais e seu progresso acompanham os jogadores. Os territórios e postos avançados ficam reservados em cada mapa. Para alternar, os jogadores afetados precisam salvar e fechar o jogo e os ataques precisam terminar."),
      actions(action(enabled ? "Desativar Mapa 3" : "Reativar Mapa 3", run(async () => {
        if (!window.confirm(enabled ? "Transferir os jogadores do Mapa 3 para o Mapa 2 temporariamente?" : "Restaurar os territórios reservados do Mapa 3?")) return;
        await api(route, "PATCH", { revision: settings.revision, event: "map3", enabled: !enabled });
        await load();
        feedback("Disponibilidade do Mapa 3 atualizada.");
      })), action("Atualizar", run(load))));
  }
  await load();
}

async function shiny({ api, root, run, feedback }) {
  const route = "moderation/shiny";
  let referralPage = 1;
  async function load() {
    const [{ promotion, pending, history, monthly }, referrals] = await Promise.all([
      api(route), api("moderation/referrals?page=" + referralPage),
    ]);
    const editable = promotion && !["ended", "stopped"].includes(promotion.state);
    const revision = { id: promotion?.id ?? null, revision: promotion?.revision ?? 0 };
    const now = Math.floor(Date.now() / 1000);
    const states = { active: "Ativa", scheduled: "Agendada", full: "Limite atingido", ended: "Encerrada", stopped: "Interrompida" };
    async function savePromotion(body) {
      await api(route + "/signup", "PATCH", { ...revision, ...body });
      await load();
      feedback("Promoção atualizada.");
    }
    const monthlyEditor = monthly ? form([
      heading("Editar programação mensal de Shiny", "h3"),
      field("Dia de envio (1 a 31)", "number", "day", { min: 1, max: 31, value: monthly.day }),
      field("Shiny por jogador", "number", "amount", { min: 1, max: 2147483647, value: monthly.amount }),
      field("Dias ativos (0 = todos)", "number", "activeDays", { min: 0, max: 365, value: monthly.activeDays ?? 0 }),
      note(monthly.due ? "Envio do mês aguardando processamento." : "Próximo envio em " + dateTime(monthly.nextAt)),
      note(monthly.lastRun ? "Último envio em " + dateTime(monthly.lastRun.ranAt) : "Nenhum envio mensal registrado."),
      note("O envio ocorre às 10h de Brasília e, em meses mais curtos, no último dia. Cada mês é creditado uma vez. Contas banidas, arquivadas ou com Shiny oculto ficam fora do envio."),
    ], "Salvar programação mensal", run(async (data) => {
      await api(route + "/monthly", "PATCH", { revision: monthly.revision, day: Number(data.day), amount: Number(data.amount),
        activeDays: Number(data.activeDays) || null });
      await load();
      feedback("Programação mensal de Shiny salva.");
    })) : card(heading("Crédito mensal automático", "h3"), note("A programação mensal não pôde ser carregada."), action("Atualizar", run(load)));
    monthlyEditor.classList.add("monthly-shiny-editor");
    root.replaceChildren(heading("Distribuir Shiny"),
      heading("Indicação de amigos", "h3"),
      note("Os cadastros são registrados mesmo quando a recompensa está pausada. Alterações valem apenas para novos cadastros."),
      form([
        field("Recompensa habilitada", "checkbox", "enabled", { checked: referrals.settings.enabled, required: false }),
        field("Shiny por cadastro", "number", "amount", { min: 1, max: 2147483647, value: referrals.settings.amount }),
      ], "Salvar campanha", run(async data => {
        await api("moderation/referrals", "PATCH", { revision: referrals.settings.revision, enabled: Boolean(data.enabled), amount: Number(data.amount) });
        await load();
        feedback("Campanha de indicação atualizada.");
      })),
      heading("Convites gerados", "h3"),
      ...(referrals.rows.length ? referrals.rows.map(row => card(element("strong", {}, `${row.username} · ${row.code}`),
        note(`${number(row.conversions)} cadastros · ${number(BigInt(row.shiny))} Shiny em recompensas`))) : [note("Nenhum convite gerado.")]),
      pageControls(referralPage, referrals.hasMore, run(async page => { referralPage = page; await load(); })),
      monthlyEditor,
      heading("Promoção para novas contas", "h3"),
      ...(promotion ? [note(`${states[promotion.state]} · ${number(promotion.awardedCount)} contas contempladas`)] : []),
      form([
        field("Início (horário local)", "datetime-local", "startsAt",
          { value: localInput(editable ? promotion.startsAt : now), disabled: Boolean(editable && promotion.state !== "scheduled") }),
        field("Término (horário local)", "datetime-local", "endsAt", { value: localInput(editable ? promotion.endsAt : now + 7 * 86400) }),
        field("Shiny inicial", "number", "balance", { min: 1, max: 2147483647, value: editable ? promotion.startingBalance : 5000 }),
        field("Limite de novas contas (opcional)", "number", "limit",
          { min: 1, max: 2147483647, required: false, value: editable ? promotion.accountLimit ?? "" : "" }),
      ], "Salvar promoção", run((data) => savePromotion({
        action: "save", startsAt: data.startsAt ? epoch(data.startsAt) : Math.floor(promotion.startsAt),
        endsAt: epoch(data.endsAt), startingBalance: Number(data.balance), accountLimit: data.limit ? Number(data.limit) : null,
      }))),
      ...(editable ? [action("Encerrar promoção", run(async () => {
        if (window.confirm("Encerrar a promoção de cadastro?")) await savePromotion({ action: "stop" });
      }))] : []),
      heading("Envio em massa", "h3"),
      form([
        field("Nome do evento", "text", "eventName", { maxLength: 100 }),
        field("Shiny por jogador", "number", "amount", { min: 1, max: 2147483647, value: pending?.amount ?? "" }),
        field("Quintais ativos nos últimos dias", "number", "activeDays", { min: 1, max: 365, value: pending?.activeDays ?? 7 }),
      ], "Gerar prévia", run(async ({ eventName, amount, activeDays }) => {
        await api(route + "/distributions", "POST", { eventName, amount: Number(amount), activeDays: Number(activeDays) });
        await load();
      })),
      ...(pending ? [card(heading(pending.eventName, "h3"),
        note(`${number(pending.eligible)} destinatários · ${number(pending.amount)} Shiny por jogador`),
        note("Prévia válida até " + dateTime(pending.expiresAt)),
        action("Confirmar envio", run(async () => {
          if (!window.confirm(`Creditar ${number(pending.amount)} Shiny para até ${number(pending.eligible)} contas?`)) return;
          const applied = await api(route + "/distributions/" + pending.id + "/apply", "POST");
          await load();
          feedback(`Envio concluído para ${number(applied.applied)} jogadores.`);
        }), { disabled: pending.eligible === 0, primary: true }))] : []),
      heading("Histórico de envios", "h3"),
      ...(history.length ? history.map((row) => card(element("strong", {}, row.eventName),
        note(`${number(row.applied)} jogadores · ${number(row.amount)} Shiny por jogador · ${dateTime(row.appliedAt)}`)))
        : [note("Nenhum envio realizado.")]));
  }
  await load();
}

async function publications({ api, root, run, feedback }) {
  const route = "moderation/news";
  const fields = (title = "", body = "") => [
    field("Título", "text", "title", { value: title, maxLength: 120 }),
    element("label", {}, "Notícia", element("textarea", { name: "body", value: body, maxLength: 4000, required: true, rows: 5 })),
  ];
  async function load(page = 1) {
    const { articles, hasMore } = await api(route + "?page=" + page);
    root.replaceChildren(heading("Publicações do servidor"),
      form([heading("Nova notícia", "h3"), ...fields()], "Criar rascunho", run(async (body) => {
        await api(route, "POST", body);
        await load();
        feedback("Rascunho criado.");
      })),
      ...articles.map((entry) => {
        const published = Boolean(entry.publishedOn);
        const path = route + "/" + entry.id;
        const change = published ? "withdraw" : "publish";
        const label = published ? "Retirar publicação" : "Publicar";
        return card(heading(entry.title, "h3"), note(published ? "Publicado em " + entry.publishedOn.split("-").reverse().join("/") : "Rascunho"),
          ...(published ? [element("p", { className: "article-body" }, entry.body)]
            : [form(fields(entry.title, entry.body), "Salvar edição", run(async (body) => {
              await api(path, "PATCH", { ...body, action: "edit", revision: entry.revision });
              await load(page);
              feedback("Rascunho atualizado.");
            }))]),
          actions(action(label, run(async () => {
            if (!window.confirm(label + " «" + entry.title + "»?")) return;
            await api(path, "PATCH", { action: change, revision: entry.revision });
            await load(page);
            feedback(published ? "Notícia retirada." : "Notícia publicada.");
          }))));
      }),
      pageControls(page, hasMore, run(load)));
  }
  await load();
}

export const moderationViews = {
  infraestrutura: infrastructureView,
  carrossel: carouselManagement,
  vps: database, quintais: yards, presentes: gifts, aliancas: alliances, eventos: eventManagement,
  krallen: context => eventManagement(context, "krallen"), shiny, noticias: publications, "fan-tastico": fans,
};
