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
    const { registered, online } = await api("overview");
    registeredCount.textContent = number(registered);
    onlineCount.textContent = number(online);
  }
  const carousel = element("div");
  root.replaceChildren(
    element("header", { className: "section-stack panel-home-header" }, heading("Olá, " + user.username, "h1"),
      actions(link("Ver meu perfil", "#perfil/" + user.id), link("Notícias do servidor", "#noticias"),
        ...(user.role === "moderator" ? [link("Editar carrossel de notícias", "#moderacao/carrossel")] : []))),
    counters,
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

async function ranking({ api, run, root }) {
  const categories = { level: "Nível", stolen: "Maior ladrão", lost: "Maior vítima" };
  async function load(category, page = 1) {
    const { players, hasMore } = await api(`ranking?type=${category}&page=${page}`);
    root.replaceChildren(heading("Ranking"), actions(choices(categories, category, run(load)), action("Atualizar", run(() => load(category, page)))),
      ...(category === "level" ? [] : [note("Saques registrados em quintais de outros jogadores.")]),
      ...(players.length ? players.map((player) => card(
        element("strong", {}, `${player.position}. ${player.username}`),
        note(category === "level" ? "Nível " + number(player.level) :
          `${number(BigInt(player.resources))} recursos · ${number(player.attacks)} ataques`),
        link("Ver perfil", "#perfil/" + player.id),
      )) : [note("Nenhum resultado registrado.")]),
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
