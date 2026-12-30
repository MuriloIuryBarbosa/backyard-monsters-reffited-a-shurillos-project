import { createFriendsView } from "./friends.js?v=8";
import { communityViews } from "./panel-community.js?v=14";
import { createChatFeed } from "./panel-chat.js?v=2";
import { moderationViews } from "./panel-moderation.js?v=11";
import { mountCarousel, mountPublicCounters } from "./panel-carousel.js?v=1";

const find = (selector) => document.querySelector(selector);
const loginForm = find("#login");
const password = loginForm.elements.password;
const showPasswordButton = find("#show-password");
const browserPicker = find("#browser-account-picker");
const manualLogin = find("#manual-login");
const forgetBrowserButton = find("#forget-browser-account");
const registerForm = find("#register");
const preferencesForm = find("#preferences");
const recoveryForm = find("#recovery");
const filter = find("#player-filter");
const rows = find("#player-rows");
const dialog = find("#change");
const changeForm = find("#change-form");
const confirm = find("#confirm-change");
const cancel = find("#cancel-change");
const numbers = new Intl.NumberFormat("pt-BR");
const referralCodePattern = /^[A-Z0-9]{8}$/;
let page = 1;
let requestNumber = 0;
let change;
let accountUser;
let panelController;
let inboxTimer;
let inboxRequest;
let pendingFriends = "";
let notificationSession;
let pendingFriendCount = 0;
let unreadChat = 0;
let unreadNews = 0;
let latestChat = "";
let latestNews = "";
let browserAccountsLoaded = false;
let browserAccountsRequest = 0;
const openProfile = (id) => { location.hash = "perfil/" + id; };
const friendsView = createFriendsView({ api, button, feedback, showError, openProfile, updateInbox });
const accountChanges = "BroadcastChannel" in window ? new BroadcastChannel("bymr-account") : null;

function readReferralCodeFromLocation() {
  const search = new URLSearchParams(location.search);
  const code = search.get("convite") ?? search.get("invite");
  if (!code) return "";
  const normalized = code.trim().toUpperCase();
  return referralCodePattern.test(normalized) ? normalized : "";
}

function applyReferralCodeFromLocation() {
  const code = readReferralCodeFromLocation();
  if (!code) return;
  registerForm.elements.referralCode.value = code;
}

function clearReferralCodeFromLocation() {
  const search = new URLSearchParams(location.search);
  if (!search.has("convite") && !search.has("invite")) return;
  search.delete("convite");
  search.delete("invite");
  const suffix = search.toString();
  history.replaceState(null, "", (suffix ? "?" + suffix : "") + "#inicio");
}

for (const select of document.querySelectorAll("[data-game-language]")) {
  select.append(find("#game-languages").content.cloneNode(true));
}

async function api(path, method = "GET", body, signal) {
  const response = await fetch("/account/" + path, {
    method, signal,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return;
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "Não foi possível concluir a operação.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function renderNotifications() {
  const total = unreadChat + unreadNews + pendingFriendCount;
  const notificationBadge = find("#notification-count");
  const notificationControl = find("#notification-center summary");
  const notificationLabel = total ? `Notificações (${total})` : "Notificações";
  notificationBadge.hidden = !total;
  notificationBadge.textContent = total ? (total > 99 ? "99+" : String(total)) : "";
  notificationBadge.setAttribute("aria-label", notificationLabel);
  notificationControl.setAttribute("aria-label", notificationLabel);
  notificationControl.title = notificationLabel;
  find("#notification-chat").textContent = unreadChat ? `${unreadChat} ${unreadChat === 1 ? "mensagem nova" : "mensagens novas"} · ${latestChat}` : "Nenhuma mensagem nova.";
  find("#notification-news").textContent = unreadNews ? `${unreadNews} ${unreadNews === 1 ? "publicação nova" : "publicações novas"} · ${latestNews}` : "Nenhuma notícia nova.";
  find("#notification-friends").textContent = pendingFriendCount ? `${pendingFriendCount} ${pendingFriendCount === 1 ? "pedido" : "pedidos"} aguardando resposta.` : "Nenhum pedido pendente.";
  for (const [selector, count] of [["#nav-chat-count", unreadChat], ["#nav-news-count", unreadNews]]) {
    const badge = find(selector);
    badge.hidden = !count;
    badge.textContent = count ? (count > 99 ? "99+" : String(count)) : "";
    badge.setAttribute("aria-label", count + (selector === "#nav-chat-count" ? " mensagens novas" : " notícias novas"));
  }
}

function readVisibleNotifications() {
  if (document.hidden) return;
  if (location.hash === "#chat") unreadChat = 0;
  if (location.hash === "#noticias") unreadNews = 0;
  renderNotifications();
}

function resetNotifications(user) {
  notificationSession?.controller.abort();
  notificationSession = undefined;
  unreadChat = unreadNews = 0;
  latestChat = latestNews = "";
  find("#notification-center").open = false;
  renderNotifications();
  if (!user) return;
  const controller = new AbortController();
  const state = notificationSession = { controller };
  const { signal } = controller;
  state.chatFeed = createChatFeed({
    api: (path) => api(path, "GET", undefined, signal), signal,
    onMessages(messages, initial) {
      if (initial || (!document.hidden && location.hash === "#chat")) return;
      const incoming = messages.filter((message) => message.userId !== user.id);
      if (!incoming.length) return;
      unreadChat += incoming.length;
      const last = incoming.at(-1);
      latestChat = `${last.username}: ${last.text}`;
      renderNotifications();
    },
    onError: showError,
  });
  const refresh = () => void loadNewsFeed().catch((error) => {
    if (!signal.aborted && error.status === 401) showError(error);
  });
  const timer = setInterval(refresh, 30_000);
  signal.addEventListener("abort", () => clearInterval(timer), { once: true });
  refresh();
}

function loadNewsFeed() {
  const state = notificationSession;
  if (!state) return api("news");
  if (state.newsRequest) return state.newsRequest;
  state.newsRequest = api("news", "GET", undefined, state.controller.signal).then((feed) => {
    if (state !== notificationSession) return feed;
    const keys = new Set(feed.articles.map((article) => JSON.stringify([article.publishedOn, article.title, article.body])));
    if (!document.hidden && location.hash === "#noticias") unreadNews = 0;
    else if (state.knownNews) {
      const added = [...keys].filter((key) => !state.knownNews.has(key));
      unreadNews += added.length;
      if (added.length) latestNews = JSON.parse(added[0])[1];
    }
    state.knownNews = keys;
    renderNotifications();
    return feed;
  }).finally(() => { state.newsRequest = undefined; });
  return state.newsRequest;
}

find("#clear-notifications").addEventListener("click", () => {
  unreadChat = unreadNews = 0;
  renderNotifications();
});
function closeNotificationCenter() {
  const center = find("#notification-center");
  center.open = false;
  center.querySelector("summary").focus();
}
find("#close-notifications").addEventListener("click", closeNotificationCenter);
find("#notification-center").addEventListener("keydown", (event) => {
  if (event.key === "Escape" && event.currentTarget.open) closeNotificationCenter();
});
for (const link of find("#notification-center").querySelectorAll("a")) {
  link.addEventListener("click", () => { find("#notification-center").open = false; });
}
document.addEventListener("visibilitychange", readVisibleNotifications);

function feedback(message = "", error = false) {
  const note = find("#feedback");
  note.textContent = message;
  note.classList.toggle("error", error);
}

function showPassword(visible) {
  password.type = visible ? "text" : "password";
  showPasswordButton.textContent = visible ? "Ocultar senha" : "Mostrar senha";
}

showPasswordButton.addEventListener("click", () => showPassword(password.type === "password"));

function selectBrowserAccount(clearPassword = true) {
  const remembered = Boolean(browserPicker.value);
  manualLogin.hidden = manualLogin.disabled = remembered;
  forgetBrowserButton.hidden = !remembered;
  if (clearPassword) password.value = "";
  showPassword(false);
}

async function refreshBrowserAccounts() {
  const request = ++browserAccountsRequest;
  try {
    const { accounts } = await api("browser-accounts");
    if (request !== browserAccountsRequest || accountUser) return;
    const previous = browserPicker.value;
    browserPicker.replaceChildren(new Option("Outra conta", ""), ...accounts.map((user) => new Option(`${user.username} · ${user.email}`, String(user.id))));
    browserPicker.value = accounts.some((user) => String(user.id) === previous) ? previous : "";
    find("#browser-accounts").hidden = !accounts.length;
    browserAccountsLoaded = true;
    selectBrowserAccount(previous !== browserPicker.value);
  } catch (error) {
    if (request === browserAccountsRequest && !accountUser) feedback("Não foi possível carregar as contas lembradas.", true);
  }
}

browserPicker.addEventListener("change", () => { selectBrowserAccount(); feedback(); });
forgetBrowserButton.addEventListener("click", async () => {
  const id = browserPicker.value;
  if (!id || forgetBrowserButton.disabled) return;
  forgetBrowserButton.disabled = true;
  try {
    await api("browser-accounts/" + id, "DELETE");
    await refreshBrowserAccounts();
    feedback("Conta esquecida neste navegador.");
  } catch (error) { showError(error); }
  finally { forgetBrowserButton.disabled = false; }
});
find("#skip-panel").addEventListener("click", (event) => {
  event.preventDefault();
  find("#conteudo").focus();
});

async function renderSession(user) {
  const accountChanged = accountUser?.id !== user?.id;
  if (accountChanged) {
    ++requestNumber;
    page = 1;
    rows.replaceChildren();
    friendsView.reset();
    panelController?.abort();
    clearInterval(inboxTimer);
    inboxRequest = undefined;
    updateInbox([]);
    if (dialog.open) dialog.close();
    ++browserAccountsRequest;
    browserAccountsLoaded = false;
  }
  accountUser = user;
  if (accountChanged) resetNotifications(user);
  find("#guest").hidden = Boolean(user);
  find("#account").hidden = !user;
  find("#panel-navigation").hidden = !user;
  find("#logout").hidden = !user;
  find("#nav-account").hidden = !user;
  find("#notification-center").hidden = !user;
  find("#nav-carousel-editor").hidden = user?.role !== "moderator";
  find("#account-role").textContent = user?.canManageRoles ? "Administração" : user?.role === "moderator" ? "Moderação" : "Jogador";
  find("#management-label").textContent = user?.canManageRoles ? "Administração" : "Moderação";
  find("#moderation-title").textContent = user?.canManageRoles ? "Administração" : "Moderação";
  find("#management-nav-group").hidden = user?.role !== "moderator";
  find("#account-title").textContent = user?.username ?? "";
  find("#account-email").textContent = user?.email ?? "";
  const playerName = find("#nav-player-name");
  playerName.textContent = user?.username ?? "";
  playerName.hidden = !user;
  const feedbackSlot = find(user ? "#panel-feedback" : "#auth-feedback");
  const status = find("#feedback");
  if (status.parentElement !== feedbackSlot) feedbackSlot.append(status);
  (user ? find("#account-recovery") : find("#guest-recovery")).append(recoveryForm);
  if (user) preferencesForm.elements.language.value = user.language;
  if (accountChanged && user) {
    inboxTimer = setInterval(refreshInbox, 15_000);
    void refreshInbox();
  }
  await showAccountView();
}

async function showAccountView() {
  ++requestNumber;
  panelController?.abort();
  const controller = panelController = new AbortController();
  const [view, argument = ""] = location.hash.slice(1).split("/");
  const moderator = accountUser?.role === "moderator";
  const recovery = view === "senha";
  const standard = ["conta", "amigos", "senha"];
  const current = accountUser && (standard.includes(view) || Object.hasOwn(communityViews, view) ||
    (moderator && view === "moderacao")) ? view : "inicio";
  const infraAllowed = moderator && accountUser?.canManageRoles;
  const modView = Object.hasOwn(moderationViews, argument) && (argument !== "infraestrutura" || infraAllowed) ? argument : "jogadores";
  readVisibleNotifications();
  find("#player-home").hidden = current !== "conta";
  find("#moderation").hidden = current !== "moderacao";
  find("#friends-panel").hidden = current !== "amigos";
  find("#mod-players").hidden = modView !== "jogadores";
  const moderationHost = find("#moderation-panel");
  const communityHost = find("#community-panel");
  communityHost.hidden = !accountUser || !Object.hasOwn(communityViews, current);
  moderationHost.hidden = current !== "moderacao" || modView === "jogadores";
  communityHost.replaceChildren();
  moderationHost.replaceChildren();
  loginForm.hidden = recovery || view === "cadastro";
  if (loginForm.hidden || accountUser) showPassword(false);
  registerForm.hidden = view !== "cadastro";
  if (!registerForm.hidden) applyReferralCodeFromLocation();
  recoveryForm.hidden = !recovery;
  find("#recovery-back").href = accountUser ? "#conta" : "#inicio";
  find("#recovery-back").textContent = accountUser ? "Voltar à conta" : "Voltar ao login";
  const navView = ["perfil", "credenciais", "fan-tastico", "senha"].includes(current) ? "conta" : current;
  for (const link of document.querySelectorAll("[data-view]")) {
    link.hidden = !accountUser || (link.dataset.view === "moderacao" && !moderator);
    if (link.dataset.view === navView) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  for (const link of document.querySelectorAll("[data-mod]")) {
    if (link.dataset.mod === "infraestrutura") link.hidden = !infraAllowed;
    if (link.dataset.mod === modView) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  }
  if (!accountUser) {
    selectBrowserAccount(false);
    mountCarousel(find("#guest-carousel"), controller.signal, "h1");
    mountPublicCounters(find("#guest-counters"), controller.signal);
    if (!browserAccountsLoaded) void refreshBrowserAccounts();
    return;
  }
  if (current === "amigos") {
    await friendsView.refresh();
    return;
  }
  if (current === "moderacao" && modView === "jogadores") {
    await loadPlayers();
    return;
  }
  const mount = current === "moderacao" ? moderationViews[modView] : communityViews[current];
  if (!mount) return;
  const host = current === "moderacao" ? moderationHost : communityHost;
  const root = document.createElement("div");
  root.className = "section-stack";
  root.textContent = "Carregando…";
  host.append(root);
  const { signal } = controller;
  const user = accountUser;
  const run = (work) => async (...args) => {
    if (signal.aborted) return;
    try {
      await work(...args);
    } catch (error) {
      if (!signal.aborted) showError(error);
    }
  };
  await run(async () => {
    try {
      await mount({
        root, run, user, argument, signal, chatFeed: notificationSession?.chatFeed,
        api: (path, method, body) => path === "news" && (!method || method === "GET") ? loadNewsFeed() : api(path, method, body, !method || method === "GET" ? signal : undefined),
        feedback: (message) => { if (!signal.aborted) feedback(message); },
        endCredentialSession: (kind, email) => { if (accountUser?.id === user.id) return endCredentialSession(kind, email); },
      });
    } catch (error) {
      root.textContent = "Não foi possível abrir esta área.";
      throw error;
    }
  })();
}

function updateInbox(requests) {
  pendingFriends = requests.map((item) => item.request_id).sort().join(",");
  pendingFriendCount = requests.length;
  renderNotifications();
  const badge = find("#nav-friend-count");
  badge.hidden = !requests.length;
  badge.textContent = requests.length ? (requests.length > 99 ? "99+" : String(requests.length)) : "";
  badge.setAttribute("aria-label", requests.length + " pedidos de amizade");
}

async function refreshInbox() {
  if (!accountUser || inboxRequest || document.hidden) return;
  const current = inboxRequest = {};
  try {
    const { incoming } = await api("friends/incoming");
    if (inboxRequest !== current) return;
    const previous = pendingFriends;
    updateInbox(incoming);
    if (previous !== pendingFriends && location.hash === "#amigos") await friendsView.refresh();
  } catch {
    // Preserve the last confirmed count while the server is unavailable.
  } finally {
    if (inboxRequest === current) inboxRequest = undefined;
  }
}

async function endCredentialSession(kind, newEmail) {
  const email = newEmail || accountUser.email;
  history.replaceState(null, "", "#inicio");
  accountChanges?.postMessage("session");
  await renderSession(null);
  loginForm.elements.email.value = email;
  feedback(kind === "email" ? "E-mail atualizado. Entre com o novo endereço." : "Senha atualizada. Entre novamente.");
}

function showError(error) {
  if (error.status === 401) void renderSession(null);
  feedback(error.message, true);
}

function button(label, fn, { disabled = false, danger = false } = {}) {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "button" + (danger ? " danger" : "");
  element.disabled = disabled;
  element.textContent = label;
  element.addEventListener("click", fn);
  return element;
}

async function disconnectPlayerGame(player) {
  if (!window.confirm(`Desconectar ${player.username} do jogo? O launcher e o painel continuarão conectados, e a pessoa poderá abrir o jogo novamente.`)) return;
  try {
    const { disconnected } = await api(`players/${player.id}/disconnect-game`, "POST", {});
    feedback(disconnected
      ? `${player.username} foi desconectado do jogo. O launcher e o painel continuam conectados.`
      : `${player.username} já não tinha uma sessão de jogo ativa. A presença foi limpa.`);
  } catch (error) {
    showError(error);
  }
}

function addPlayer(player) {
  const row = rows.insertRow();
  const name = row.insertCell();
  const username = document.createElement("strong");
  username.textContent = player.username;
  const id = document.createElement("span");
  id.className = "secondary";
  id.textContent = "#" + player.id;
  name.append(username, id);
  const status = row.insertCell();
  status.textContent = player.archived ? (player.banned ? "Arquivada · banida" : "Arquivada") : player.banned ? "Banida" : "Ativa";
  if (player.banned) {
    const details = document.createElement("span");
    details.className = "secondary";
    details.textContent = (player.bannedAt ? new Date(player.bannedAt).toLocaleString("pt-BR") : "Data não registrada") + " · " + (player.banReason || "Motivo não registrado");
    status.append(details);
  }
  row.insertCell().textContent = player.roleProtected ? "Gestão de papéis" : player.role === "moderator" ? "Moderação" : "Jogador";
  const balance = row.insertCell();
  balance.className = "credits";
  balance.textContent = player.credits === null ? "Sem quintal" : numbers.format(player.credits);
  if (player.shinyLocked) {
    const locked = document.createElement("span");
    locked.className = "secondary";
    locked.textContent = "Shiny oculto no jogo";
    balance.append(locked);
  }
  row.insertCell().textContent = player.email || "Sem e-mail cadastrado";
  const actions = document.createElement("div");
  actions.className = "row-actions";
  row.insertCell().append(actions);
  const protectedAccount = player.banProtected || player.role === "moderator" || accountUser.id === player.id;
  if (!player.archived && !player.banned) actions.append(button("Ver perfil", () => openProfile(player.id)));
  if (!player.archived) actions.append(button("Ajustar Shiny", () => openChange("shiny", player), { disabled: player.credits === null }));
  if (accountUser.canManageRoles && accountUser.id !== player.id && !player.roleProtected && !player.banned && !player.archived) {
    actions.append(button("Alterar papel", () => openChange("role", player)));
  }
  if (!protectedAccount) {
    actions.append(button("Desconectar do jogo", () => disconnectPlayerGame(player)));
    actions.append(button(player.banned ? "Desbanir" : "Banir", () => openChange(player.banned ? "unban" : "ban", player), { danger: !player.banned }));
    actions.append(button(player.archived ? "Restaurar" : "Arquivar", () => openChange(player.archived ? "restore" : "archive", player), { danger: !player.archived }));
  }
}

async function loadPlayers() {
  const currentRequest = ++requestNumber;
  const params = new URLSearchParams(new FormData(filter));
  params.set("page", String(page));
  try {
    const data = await api("players?" + params);
    if (currentRequest !== requestNumber) return;
    const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
    if (page > lastPage) {
      page = lastPage;
      await loadPlayers();
      return;
    }
    rows.replaceChildren();
    for (const player of data.players) addPlayer(player);
    if (!data.players.length) {
      const empty = rows.insertRow().insertCell();
      empty.colSpan = 6;
      empty.textContent = "Nenhum jogador encontrado.";
    }
    find("#result-count").textContent = numbers.format(data.total) + (data.total === 1 ? " conta" : " contas");
    find("#pages").hidden = lastPage < 2;
    find("#previous").disabled = page <= 1;
    find("#next").disabled = page >= lastPage;
    find("#page-number").textContent = page + " de " + lastPage;
  } catch (error) {
    if (currentRequest !== requestNumber) return;
    rows.replaceChildren();
    find("#result-count").textContent = "";
    find("#pages").hidden = true;
    if (error.status === 403) find("#moderation").hidden = true;
    showError(error);
  }
}

function openChange(action, player) {
  change = { action, player };
  changeForm.reset();
  const shiny = action === "shiny";
  const ban = action === "ban";
  const label = { shiny: "Ajustar Shiny", archive: "Arquivar conta", restore: "Restaurar conta", role: "Alterar papel", ban: "Banir conta", unban: "Desbanir conta" }[action];
  find("#change-title").textContent = label;
  confirm.textContent = shiny ? "Aplicar ajuste" : label;
  find("#change-description").textContent = shiny
    ? player.username + " tem " + numbers.format(player.credits) + " Shiny."
    : action === "role"
      ? (player.role === "moderator" ? "Retirar a moderação de " : "Conceder moderação a ") + player.username + "?"
    : action === "archive"
      ? player.username + " perderá o acesso ao jogo. Você pode restaurar o cadastro na lista de contas arquivadas."
      : action === "ban" ? "Bloquear o acesso de " + player.username + " ao jogo, launcher e painel até o desbanimento."
      : action === "unban" ? "Remover o banimento de " + player.username + "? " + (player.archived ? "A conta continuará arquivada até ser restaurada." : "O jogador poderá entrar novamente.")
      : "Restaurar a conta de " + player.username + "?" + (player.banned ? " O banimento continuará ativo." : "");
  find("#shiny-fields").hidden = !shiny;
  find("#quantity").required = shiny;
  find("#ban-fields").hidden = !ban;
  find("#ban-reason").required = ban;
  find("#change-error").hidden = true;
  dialog.showModal();
  (shiny ? find("#quantity") : ban ? find("#ban-reason") : cancel).focus();
}

changeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const { action, player } = change;
  const path = "players/" + player.id;
  confirm.disabled = cancel.disabled = true;
  try {
    if (action === "shiny") {
      const delta = find("#quantity").valueAsNumber * (find("#direction").value === "add" ? 1 : -1);
      if (change.delta !== delta) {
        change.delta = delta;
        change.operationId = crypto.randomUUID();
      }
      const { credits } = await api(path + "/shiny", "PATCH", { delta, operationId: change.operationId });
      feedback("Saldo de " + player.username + " atualizado para " + numbers.format(credits) + " Shiny.");
    } else if (action === "role") {
      const role = player.role === "moderator" ? "player" : "moderator";
      await api(path + "/role", "PATCH", { role, expectedRole: player.role });
      feedback(role === "moderator" ? "Acesso à moderação concedido." : "Acesso à moderação retirado.");
    } else if (action === "ban" || action === "unban") {
      const banned = action === "ban";
      const reason = find("#ban-reason").value.trim();
      if (banned && !reason) throw new Error("Informe o motivo do banimento.");
      await api(path + "/ban", "PATCH", banned ? { banned, reason } : { banned });
      feedback(banned ? "Conta banida." : player.archived ? "Banimento removido. A conta permanece arquivada." : "Conta desbanida.");
    } else {
      await (action === "archive" ? api(path, "DELETE") : api(path + "/restore", "POST"));
      feedback(action === "archive" ? "Conta arquivada." : player.banned ? "Conta restaurada. O banimento continua ativo." : "Conta restaurada.");
    }
    dialog.close();
    await loadPlayers();
  } catch (error) {
    if (error.status === 401) {
      dialog.close();
      showError(error);
    } else {
      find("#change-error").textContent = error.message;
      find("#change-error").hidden = false;
    }
  } finally {
    confirm.disabled = cancel.disabled = false;
  }
});

dialog.addEventListener("cancel", (event) => {
  if (confirm.disabled) event.preventDefault();
});
cancel.addEventListener("click", () => dialog.close());

function submitForm(form, path, method, success) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector("button[type=submit]");
    if (submit.disabled) return;
    const label = submit.textContent;
    const login = form === loginForm;
    submit.disabled = true;
    form.setAttribute("aria-busy", "true");
    if (submit.dataset.pending) submit.textContent = submit.dataset.pending;
    if (login) {
      showPassword(false);
      showPasswordButton.disabled = true;
    }
    feedback();
    try {
      const rememberedId = login ? browserPicker.value : "";
      const body = Object.fromEntries(new FormData(form));
      if (login) body.remember = find("#remember-login").checked;
      if (form === registerForm) body.remember = find("#remember-registration").checked;
      await success(await (rememberedId ? api("browser-accounts/" + rememberedId + "/login", "POST") : api(path, method, body)));
    } catch (error) {
      if (login && error.status === 401) { browserAccountsLoaded = false; void refreshBrowserAccounts(); }
      showError(error);
    } finally {
      submit.textContent = label;
      form.removeAttribute("aria-busy");
      submit.disabled = false;
      if (login) showPasswordButton.disabled = false;
    }
  });
}

async function signedIn({ user, verificationRequired, rememberedUpdated }) {
  if (location.hash === "#cadastro") history.replaceState(null, "", "#inicio");
  clearReferralCodeFromLocation();
  loginForm.reset();
  registerForm.reset();
  if (verificationRequired) {
    await renderSession(null);
    feedback("Conta criada. Conclua a verificação no Discord para entrar.");
    return;
  }
  accountChanges?.postMessage("session");
  await renderSession(user);
  if (rememberedUpdated === false) feedback("Você entrou na conta, mas não foi possível atualizar as contas lembradas.", true);
  if (user) find("#conteudo").focus();
}

submitForm(loginForm, "login", "POST", signedIn);
submitForm(registerForm, "register", "POST", signedIn);
submitForm(preferencesForm, "preferences", "PATCH", ({ user }) => {
  accountUser = user;
  feedback("Idioma salvo. Ele será usado na próxima abertura do jogo.");
});
submitForm(recoveryForm, "forgot-password", "POST", () => {
  recoveryForm.reset();
  feedback("Se a conta existir, você receberá um link por e-mail.");
});

find("#logout").addEventListener("click", async (event) => {
  const submit = event.currentTarget;
  submit.disabled = true;
  try {
    await api("logout", "POST");
    history.replaceState(null, "", "#inicio");
    accountChanges?.postMessage("session");
    filter.reset();
    page = 1;
    await renderSession(null);
    loginForm.elements.email.focus();
    feedback();
  } catch (error) {
    showError(error);
  } finally {
    submit.disabled = false;
  }
});

filter.addEventListener("submit", (event) => {
  event.preventDefault();
  feedback();
  page = 1;
  void loadPlayers();
});
filter.elements.status.addEventListener("change", () => filter.requestSubmit());
find("#previous").addEventListener("click", () => { --page; void loadPlayers(); });
find("#next").addEventListener("click", () => { ++page; void loadPlayers(); });
find("#own-profile").addEventListener("click", () => openProfile(accountUser.id));
window.addEventListener("hashchange", () => {
  feedback();
  void showAccountView();
});

registerForm.elements.referralCode.addEventListener("input", (event) => {
  const input = event.currentTarget;
  input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
});

async function syncSession() {
  try {
    const { user } = await api("session");
    if (user.id !== accountUser?.id || user.role !== accountUser?.role ||
        user.canManageRoles !== accountUser?.canManageRoles) await renderSession(user);
    return true;
  } catch (error) {
    if (error.status === 401 || !accountUser) await renderSession(null);
    if (error.status !== 401) showError(error);
    return Boolean(accountUser);
  }
}

accountChanges?.addEventListener("message", () => void syncSession());
await syncSession();
