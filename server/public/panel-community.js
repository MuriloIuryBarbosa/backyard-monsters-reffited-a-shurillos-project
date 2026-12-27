import { action, actions, card, choices, dateTime, element, field, form, heading, link, note,
  number, pageControls, yardName } from "./panel-ui.js";
import { communityChat } from "./panel-chat.js?v=2";
import { mountCarousel } from "./panel-carousel.js?v=1";

function articles(items) {
  return items.length ? items.map((article) => card(
    heading(article.title, "h3"), note(article.publishedOn.split("-").reverse().join("/")),
    element("p", { className: "article-body" }, article.body),
  )) : [note("Nenhuma notícia publicada.")];
}

async function home({ api, root, run, user, signal }) {
  const registeredCount = element("strong", {}, "—");
  const onlineCount = element("strong", {}, "—");
  const serverStatus = note("Status do servidor: atualizando…");
  const onlineTitle = element("h2", { id: "online-players-title" }, "Jogadores online");
  const onlineList = element("div", { className: "online-players-list" });
  const onlineDialog = element("dialog", { className: "panel online-players-dialog" }, onlineTitle, onlineList,
    element("form", { method: "dialog", className: "dialog-actions" },
      element("button", { type: "submit", className: "button", autofocus: true }, "Fechar")));
  onlineDialog.setAttribute("aria-labelledby", onlineTitle.id);
  const onlineButton = action("Jogadores online", run(async () => {
    const { registered, players } = await api("overview/online");
    if (signal.aborted) return;
    registeredCount.textContent = number(registered);
    onlineCount.textContent = number(players.length);
    onlineList.replaceChildren(players.length
      ? element("ul", {}, ...players.map((name) => element("li", {}, name)))
      : note("Nenhum jogador online agora."));
    onlineDialog.showModal();
  }));
  onlineButton.className = "panel-stat online-counter";
  onlineButton.setAttribute("aria-haspopup", "dialog");
  onlineButton.replaceChildren(element("span", { className: "secondary" }, "Jogadores online"), onlineCount);
  onlineDialog.addEventListener("close", () => onlineButton.focus());
  const counters = element("div", { className: "panel-stats", ariaLive: "off" },
    element("div", { className: "panel-stat" }, note("Cadastrados"), registeredCount), onlineButton);
  async function update() {
    const [overview, status] = await Promise.allSettled([api("overview"), api("overview/status")]);
    if (signal.aborted) return;
    if (overview.status === "fulfilled") {
      registeredCount.textContent = number(overview.value.registered);
      onlineCount.textContent = number(overview.value.online);
    } else {
      registeredCount.textContent = onlineCount.textContent = "Indisponível";
    }
    serverStatus.textContent = status.status === "fulfilled"
      ? `Mapa 3: ${status.value.map3Enabled ? "ativado" : "desativado"} · Eventos: ${status.value.events.join(", ") || "nenhum em andamento"}`
      : "Status do servidor indisponível";
  }
  const carousel = element("div");
  root.replaceChildren(
    element("header", { className: "section-stack panel-home-header" }, heading("Olá, " + user.username, "h1"),
      actions(link("Ver meu perfil", "#perfil/" + user.id), link("Notícias do servidor", "#noticias"),
        ...(user.role === "moderator" ? [link("Editar carrossel e loja do jogo", "#moderacao/carrossel")] : []))),
    counters,
    serverStatus,
    carousel,
    element("div", { className: "panel panel-card launcher-card" },
      element("div", {}, heading("Jogar no Windows", "h3"), note("Use esta mesma conta no launcher.")),
      link("Ver downloads", "/quintal-dos-monstros/#downloads")),
    onlineDialog,
  );
  mountCarousel(carousel, signal);
  void update().catch(() => {});
  refreshWhileOpen(signal, update);
}

function refreshWhileOpen(signal, update) {
  if (signal.aborted) return;
  const timer = setInterval(() => {
    if (!document.hidden) void update().catch(() => {});
  }, 30_000);
  signal.addEventListener("abort", () => clearInterval(timer), { once: true });
}

async function news({ api, root, run, user, signal }) {
  const feed = element("div", { className: "section-stack" });
  let version;
  async function load() {
    const { articles: published } = await api("news");
    const contents = JSON.stringify(published);
    if (contents !== version) feed.replaceChildren(...articles(published));
    version = contents;
  }
  await load();
  root.replaceChildren(heading("Notícias"), actions(
    action("Atualizar", run(load)),
    ...(user.role === "moderator" ? [link("Gerenciar publicações", "#moderacao/noticias")] : []),
  ), feed);
  refreshWhileOpen(signal, load);
}

const rankingMapLabel = (version) => [1, 2, 3].includes(version) ? "Mapa " + version : "Sem mapa";

function rankingProfileTooltip(api, signal) {
  const tip = element("div", { id: "ranking-profile-tooltip", className: "panel ranking-profile-tooltip", hidden: true });
  tip.setAttribute("role", "tooltip");
  document.body.append(tip);
  const profiles = new Map();
  let active;
  let timer;
  function hide() {
    clearTimeout(timer);
    active?.anchor.removeAttribute("aria-describedby");
    active = undefined;
    tip.hidden = true;
  }
  function reset() {
    hide();
    profiles.clear();
  }
  signal.addEventListener("abort", () => { reset(); tip.remove(); }, { once: true });
  window.addEventListener("scroll", hide, { capture: true, signal });
  window.addEventListener("resize", hide, { signal });

  function display(context, body) {
    if (active !== context || signal.aborted) return;
    tip.replaceChildren(element("strong", { className: "ranking-profile-name" }, context.player.username), ...body);
    tip.hidden = false;
    context.anchor.setAttribute("aria-describedby", tip.id);
    const anchor = context.anchor.getBoundingClientRect();
    const bounds = tip.getBoundingClientRect();
    const left = Math.max(8, Math.min(anchor.left, innerWidth - bounds.width - 8));
    const top = anchor.bottom + bounds.height + 8 <= innerHeight ? anchor.bottom + 6 : Math.max(8, anchor.top - bounds.height - 6);
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }

  function openProfilePreview(anchor, player) {
    if (active?.anchor === anchor) return;
    hide();
    const context = active = { anchor, player };
    timer = setTimeout(async () => {
      if (signal.aborted || active !== context) return;
      const map = rankingMapLabel(player.mapVersion);
      let request = profiles.get(player.id);
      if (!request) {
        display(context, [note(map), note("Carregando perfil…")]);
        request = api("profiles/" + player.id);
        profiles.set(player.id, request);
      }
      try {
        const profile = await request;
        if (!profile || profile.id !== player.id) throw new Error("Perfil não confirmado.");
        const location = profile.location;
        const missions = profile.missions ?? [];
        const rewards = missions.filter(mission => mission.claimed).length;
        const relation = friendshipLabels[profile.relation];
        display(context, [
          note([profile.moderator ? "Moderação" : "Jogador", profile.level == null ? "Sem quintal" : "Nível " + number(profile.level)].join(" · ")),
          note([rankingMapLabel(location?.mapVersion ?? player.mapVersion), location?.world].filter(Boolean).join(" · ")),
          ...(location ? [note(`Coordenadas: X ${location.x} · Y ${location.y}`)] : []),
          ...(relation ? [note(relation)] : []),
          note(`Missões concluídas: ${number(missions.length)} · ${number(rewards)} ${rewards === 1 ? "recompensa coletada" : "recompensas coletadas"}`),
          note("Clique no nome para abrir o perfil completo."),
        ]);
      } catch {
        if (profiles.get(player.id) === request) profiles.delete(player.id);
        display(context, [note(map), note("Perfil indisponível no momento. Clique no nome para abrir.")]);
      }
    }, 350);
  }

  return {
    reset,
    bind(anchor, player) {
      anchor.addEventListener("mouseenter", () => openProfilePreview(anchor, player));
      anchor.addEventListener("focus", () => openProfilePreview(anchor, player));
      anchor.addEventListener("mouseleave", () => { if (active?.anchor === anchor && document.activeElement !== anchor) hide(); });
      anchor.addEventListener("blur", () => { if (active?.anchor === anchor && !anchor.matches(":hover")) hide(); });
      anchor.addEventListener("keydown", (event) => { if (event.key === "Escape") hide(); });
    },
  };
}

async function ranking({ api, run, root, signal }) {
  const categories = { level: "Nível", stolen: "Maior ladrão", lost: "Maior vítima", alliances: "Alianças", outposts: "Postos mapa 2" };
  const preview = rankingProfileTooltip(api, signal);
  let latest = 0;
  async function load(category, page = 1) {
    const request = ++latest;
    preview.reset();
    const data = await api(`ranking?type=${category}&page=${page}`);
    const { hasMore } = data;
    if (signal.aborted || request !== latest) return;
    preview.reset();
    if (category === "alliances") {
      const rows = data.alliances;
      const headers = ["Posição", "Aliança", "Mapa", "Pontos de império", "Membros"];
      const table = element("div", { className: "panel table-scroll ranking-table", tabIndex: 0, ariaLabel: "Ranking de alianças" },
        element("table", {}, element("thead", {}, element("tr", {}, ...headers.map(label => element("th", { scope: "col" }, label)))),
          element("tbody", {}, ...rows.map(row => element("tr", {},
            ...[number(row.position), row.name, rankingMapLabel(row.mapVersion), number(BigInt(row.points)), number(row.members)]
              .map((value, index) => {
                const td = element("td", {}, value);
                td.dataset.label = headers[index];
                return td;
              }))))));
      root.replaceChildren(heading("Ranking"), actions(choices(categories, category, run(load)), action("Atualizar", run(() => load(category, page)))),
        note("Pontos de império dos membros."), ...(rows.length ? [table] : [note("Nenhuma aliança encontrada.")]),
        pageControls(page, hasMore, run(next => load(category, next))));
      return;
    }
    const { players } = data;
    const byLevel = category === "level";
    const byOutposts = category === "outposts";
    const scoreLabel = byLevel ? "Nível" : byOutposts ? "Postos avançados" : category === "stolen" ? "Recursos roubados" : "Recursos perdidos";
    const attacksLabel = category === "stolen" ? "Ataques feitos" : "Ataques sofridos";
    const headers = ["Posição", "Jogador", "Mapa", scoreLabel, ...(!byLevel && !byOutposts ? [attacksLabel] : [])];
    const cell = (label, value) => {
      const td = element("td", {}, value);
      td.dataset.label = label;
      return td;
    };
    const table = element("div", { className: "panel table-scroll ranking-table", tabIndex: 0, ariaLabel: "Ranking dos jogadores" },
      element("table", {},
        element("thead", {}, element("tr", {}, ...headers.map(label => element("th", { scope: "col" }, label)))),
        element("tbody", {}, ...players.map(player => {
          const name = element("a", { className: "ranking-player-link", href: "#perfil/" + player.id, ariaLabel: "Ver perfil de " + player.username }, player.username);
          preview.bind(name, player);
          return element("tr", {},
            cell("Posição", number(player.position)),
            cell("Jogador", name),
            cell("Mapa", element("span", { className: "ranking-map" }, rankingMapLabel(player.mapVersion))),
            cell(scoreLabel, byLevel ? number(player.level) : byOutposts ? number(player.outposts) : number(BigInt(player.resources))),
            ...(!byLevel && !byOutposts ? [cell(attacksLabel, number(player.attacks))] : []));
        }))));
    root.replaceChildren(heading("Ranking"), actions(choices(categories, category, run(load)), action("Atualizar", run(() => load(category, page)))),
      ...(byOutposts ? [note("Postos ativos no mapa 2.")] : category === "level" ? [] : [note("Saques registrados em quintais de outros jogadores.")]),
      ...(players.length ? [table] : [note("Nenhum resultado registrado.")]),
      pageControls(page, hasMore, run((next) => load(category, next))));
  }
  await load("level");
}

async function attacks({ api, run, root }) {
  const directions = { received: "Recebidos", sent: "Realizados" };
  async function load(direction, page = 1) {
    const result = await api(`attack-logs?direction=${direction}&page=${page}`);
    root.replaceChildren(heading("Histórico de ataques"), actions(choices(directions, direction, run(load)), action("Atualizar", run(() => load(direction, page)))),
      ...(result.attacks.length ? result.attacks.map((item) => {
        const location = item.x !== null && item.y !== null ? ` · (${item.x}, ${item.y})` : "";
        const details = item.loot ? element("details", {},
          element("summary", {}, `${number(BigInt(item.loot.total))} recursos saqueados`),
          element("ul", {}, ...(item.yardType === "inferno" ? ["Osso", "Carvão", "Enxofre", "Magma"]
            : ["Gravetos", "Pedras", "Massinha", "Gooleca"]).map((label, i) =>
            element("li", {}, `${label} · ${number(item.loot.resources[i])}`))),
        ) : note("Sem saque registrado");
        return card(heading(item.opponent || "Jogador", "h3"), note(yardName(item.yardType) + location),
          note(dateTime(item.startedAt)), details);
      }) : [note("Nenhum ataque nesta lista.")]),
      pageControls(page, result.hasMore, run((next) => load(direction, next))));
  }
  await load("received");
}

const friendshipLabels = {
  friends: "Amigos",
  pending_incoming: "Pedido recebido",
  pending_outgoing: "Pedido enviado",
};

let missionCatalog;
async function profile(context) {
  const { api, root, argument, run, feedback, signal } = context;
  if (!/^[1-9][0-9]{0,9}$/.test(argument)) throw new Error("Jogador inválido.");
  const player = await api("profiles/" + argument);
  missionCatalog ??= fetch("/quest-catalog.json?v=1").then(async (response) => {
    if (!response.ok) throw new Error();
    return await response.json();
  }).catch(() => {
    missionCatalog = undefined;
    return {};
  });
  const { missions = [], fallbackImage = "popups/completequest.png" } = await missionCatalog;
  const byId = new Map(missions.map((item) => [item.region + "/" + item.id, item]));
  const location = player.location;
  const friendship = actions();
  const friendshipLabel = friendshipLabels[player.relation];
  if (friendshipLabel) friendship.append(note(friendshipLabel));
  if (player.relation === "none") {
    friendship.append(action("Adicionar como amigo", run(async () => {
      feedback();
      const { status } = await api("friends/request", "POST", { userid: player.id });
      if (signal.aborted) return;
      const accepted = status === "accepted";
      friendship.replaceChildren(note(friendshipLabels[accepted ? "friends" : "pending_outgoing"]));
      if (accepted) await profile(context);
      feedback(accepted ? player.username + " entrou na sua lista de amigos." : "Pedido enviado a " + player.username + ".");
    }), { primary: true }));
  }

  root.replaceChildren(heading(player.username), note(
    [player.level ? "Nível " + player.level : "Sem quintal", player.moderator ? "Moderação" : ""].filter(Boolean).join(" · ")),
    ...(friendship.childElementCount ? [friendship] : []),
    card(heading("Localização do quintal", "h3"), ...(location ? [
      note(`Mapa ${location.mapVersion} · ${location.world} · (${location.x}, ${location.y})`),
      ...(location.sameWorld === false ? [note("Este quintal fica fora do seu mapa atual.")] : []),
      ...(navigator.clipboard ? [action("Copiar coordenadas", run(async () => {
        await navigator.clipboard.writeText(location.x + ", " + location.y);
        feedback("Coordenadas copiadas.");
      }))] : []),
    ] : [note(!player.level ? "O jogador ainda precisa criar o quintal."
      : player.locationShared ? "O quintal ainda está sem coordenadas no mapa mundial."
        : "As coordenadas do quintal são compartilhadas com amigos.")])),
    heading(player.missions.length === 1 ? "1 missão concluída" : `${number(player.missions.length)} missões concluídas`, "h3"));
  for (const [region, label] of [["surface", "Superfície"], ["inferno", "Inferno"]]) {
    const entries = player.missions.filter((item) => item.region === region);
    if (!entries.length) continue;
    root.append(note(label), element("div", { className: "mission-list" }, ...entries.map((item) => {
      const mission = byId.get(item.region + "/" + item.id);
      const artwork = (mission?.image ?? fallbackImage).split("/").map(encodeURIComponent).join("/");
      return element("div", { className: "panel panel-card mission-card" },
        element("img", { src: "/assets/" + artwork, alt: "", loading: "lazy", width: 48, height: 48 }),
        element("strong", {}, mission?.title ?? "Missão " + item.id),
        note(item.claimed ? "Recompensa recebida" : "Recompensa disponível"));
    })));
  }
  if (!player.missions.length) root.append(note("Nenhuma missão concluída."));
}

async function fanQuest({ api, root, run, feedback }) {
  async function render() {
    const state = await api("fan-quest");
    root.replaceChildren(heading("Fan-Tástico"), link("Voltar à conta", "#conta"));
    if (state.status === "completed") {
      root.append(card(note("Missão concluída. Reabra o jogo para atualizar a lista de missões.")));
      return;
    }
    root.append(note("Siga @shurillo no TikTok. Envie o código por mensagem direta e, após a confirmação, receba 50 Shiny."),
      element("a", { className: "button", href: "https://www.tiktok.com/@shurillo", target: "_blank", rel: "noopener noreferrer" }, "Abrir perfil no TikTok"),
      form([field("Seu @ no TikTok", "text", "handle", { maxLength: 25, value: state.handle ?? "" })],
        state.code ? "Salvar outro @" : "Gerar código", run(async ({ handle }) => {
          await api("fan-quest", "PUT", { handle });
          await render();
        })));
    if (state.code) root.append(card(
      note("Envie este código por mensagem direta ao @shurillo."),
      field("Código de verificação", "text", "code", { readOnly: true, value: state.code }),
      ...(navigator.clipboard ? [action("Copiar código", run(async () => {
        await navigator.clipboard.writeText(state.code);
        feedback("Código copiado.");
      }))] : [])));
  }
  await render();
}

function credentials({ api, root, run, endCredentialSession }) {
  const current = () => field("Senha atual", "password", "currentPassword", { autocomplete: "current-password", maxLength: 256 });
  const submit = (change) => run(async (data) => {
    if (change === "password" && data.password !== data.confirmation) throw new Error("As novas senhas precisam ser iguais.");
    if (!window.confirm("Esta alteração encerra as sessões da conta. Salve o quintal antes de continuar.")) return;
    delete data.confirmation;
    await api("credentials", "PATCH", { ...data, change });
    await endCredentialSession(change, data.email);
  });
  root.replaceChildren(heading("E-mail e senha"), link("Voltar à conta", "#conta"),
    form([heading("Alterar e-mail", "h3"), field("Novo e-mail", "email", "email", { maxLength: 254 }), current()],
      "Atualizar e-mail", submit("email")),
    form([heading("Alterar senha", "h3"), current(),
      field("Nova senha", "password", "password", { autocomplete: "new-password", minLength: 8, maxLength: 72 }),
      field("Confirme a nova senha", "password", "confirmation", { autocomplete: "new-password", minLength: 8, maxLength: 72 })],
    "Atualizar senha", submit("password")));
}

function shop({ root }) {
  root.replaceChildren(heading("Loja de Shiny"), note("Compras em breve."),
    ...[100, 500, 1200, 2500].map((amount) => card(heading(number(amount) + " Shiny", "h3"),
      action("Comprar", () => {}, { disabled: true }))));
}

export const communityViews = {
  inicio: home, chat: communityChat, ranking, ataques: attacks, noticias: news, perfil: profile,
  "fan-tastico": fanQuest, credenciais: credentials, loja: shop,
};
