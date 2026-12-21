const sections = {
  friends: ["#friend-list", "#friends-count", "Sua lista de amigos está vazia."],
  incoming: ["#friend-incoming", "#incoming-count", "Nenhum pedido recebido."],
  outgoing: ["#friend-outgoing", "#outgoing-count", "Nenhum pedido enviado."],
};

const shinyFormatter = new Intl.NumberFormat("pt-BR");

export function createFriendsView({ api, button, feedback, showError, openProfile, updateInbox }) {
  const form = document.querySelector("#friend-search");
  const results = document.querySelector("#friend-results");
  const referralCode = document.querySelector("#friend-invite-code");
  const referralLink = document.querySelector("#friend-invite-link");
  const referralCount = document.querySelector("#friend-referral-count");
  const referralShiny = document.querySelector("#friend-referral-shiny");
  const copyCode = document.querySelector("#copy-friend-code");
  const copyLink = document.querySelector("#copy-friend-link");
  let term = "";
  let listRequest = 0;
  let searchRequest = 0;
  let referralRequest = 0;
  let session = 0;

  const respond = (player, accept) => ({ request_id: player.request_id, accept });
  const target = (player) => ({ userid: player.user_id });

  function updateReferral(data = null) {
    referralCode.value = data?.code ?? "";
    referralLink.value = data?.inviteLink ?? "";
    referralCount.textContent = String(data?.invites ?? 0);
    referralShiny.textContent = shinyFormatter.format(data?.shinyEarned ?? 0);
  }

  async function copyField(input, copiedMessage) {
    if (!input.value) {
      feedback("Gere seu convite antes de copiar.", true);
      return;
    }
    if (!navigator.clipboard?.writeText) {
      feedback("Seu navegador não liberou cópia automática. Selecione e copie manualmente.", true);
      return;
    }
    await navigator.clipboard.writeText(input.value);
    feedback(copiedMessage);
  }

  function action(label, path, data, message, options = {}) {
    return button(label, async (event) => {
      if (options.confirm && !window.confirm(options.confirm)) return;
      const control = event.currentTarget;
      const activeSession = session;
      control.disabled = true;
      feedback();
      try {
        const result = await api("friends/" + path, "POST", data);
        if (activeSession !== session) return;
        feedback(typeof message === "function" ? message(result) : message);
        await refresh();
      } catch (error) {
        if (activeSession === session) showError(error);
      } finally {
        control.disabled = false;
      }
    }, options);
  }

  function acceptOrDecline(player) {
    return [
      action("Aceitar", "respond", respond(player, true), player.username + " entrou na sua lista de amigos."),
      action("Recusar", "respond", respond(player, false), "Pedido recusado."),
    ];
  }

  const cancelRequest = (player) =>
    action("Cancelar pedido", "remove", target(player), "Pedido cancelado.");

  function playerRow(list, player, actions, state) {
    const row = document.createElement("li");
    row.className = "friend-row";
    const info = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = player.username;
    const details = document.createElement("span");
    details.className = "secondary";
    const level = player.level > 0 ? "Nível " + player.level : "Sem quintal";
    details.textContent = [level, player.online ? "Online" : "Offline", state].filter(Boolean).join(" · ");
    info.append(name, details);
    row.append(info);
    const controls = document.createElement("div");
    controls.className = "row-actions";
    controls.append(button("Ver perfil", () => openProfile(player.user_id)), ...actions);
    row.append(controls);
    list.append(row);
  }

  function empty(list, message) {
    const row = document.createElement("li");
    row.className = "secondary";
    row.textContent = message;
    list.append(row);
  }

  async function listFriends() {
    const pending = ++listRequest;
    try {
      const data = await api("friends");
      if (pending !== listRequest) return;
      updateInbox(data.incoming);
      for (const [group, [selector, count, emptyMessage]] of Object.entries(sections)) {
        const list = document.querySelector(selector);
        const players = data[group];
        document.querySelector(count).textContent = players.length;
        list.replaceChildren();
        if (!players.length) empty(list, emptyMessage);
        for (const player of players) {
          const cooling = player.gift_ready_at > Date.now() / 1000;
          const actions = group === "incoming" ? acceptOrDecline(player)
            : group === "outgoing" ? [cancelRequest(player)]
              : [action("Enviar presente", "gift", target(player), "Presente enviado para " + player.username + ".", { disabled: cooling }),
                action("Remover amigo", "remove", target(player), player.username + " saiu da sua lista de amigos.", {
                  danger: true,
                  confirm: "Remover " + player.username + " da sua lista de amigos?",
                })];
          const status = group === "friends" ? cooling
            ? "Próximo presente em " + new Date(player.gift_ready_at * 1000).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
            : "Presente disponível" : "";
          playerRow(list, player, actions, status);
        }
      }
    } catch (error) {
      if (pending === listRequest) showError(error);
    }
  }

  async function search() {
    if (!term) return;
    const pending = ++searchRequest;
    try {
      const { players } = await api("friends/search?" + new URLSearchParams({ search: term }));
      if (pending !== searchRequest) return;
      results.hidden = false;
      results.replaceChildren();
      if (!players.length) empty(results, "Nenhum jogador encontrado.");
      for (const player of players) {
        if (player.relation === "friends") {
          playerRow(results, player, [], "Amigo");
        } else if (player.relation === "pending_incoming") {
          playerRow(results, player, acceptOrDecline(player), "Pedido recebido");
        } else if (player.relation === "pending_outgoing") {
          playerRow(results, player, [cancelRequest(player)], "Pedido enviado");
        } else {
          playerRow(results, player, [action("Adicionar", "request", target(player),
            ({ status }) => status === "accepted" ? player.username + " entrou na sua lista de amigos."
              : "Pedido enviado a " + player.username + ".")]);
        }
      }
    } catch (error) {
      if (pending === searchRequest) showError(error);
    }
  }

  async function loadReferral() {
    const pending = ++referralRequest;
    try {
      const referral = await api("friends/referral");
      if (pending !== referralRequest) return;
      updateReferral(referral);
    } catch (error) {
      if (pending === referralRequest) showError(error);
    }
  }

  async function refresh() {
    await Promise.all([listFriends(), search(), loadReferral()]);
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    feedback();
    const query = form.elements.search.value.trim();
    if (query.length < 2) {
      feedback("Digite pelo menos dois caracteres do nome do jogador.", true);
      return;
    }
    term = query;
    void search();
  });

  document.querySelector("#refresh-friends").addEventListener("click", () => {
    feedback();
    void refresh();
  });

  copyCode.addEventListener("click", async () => {
    try {
      await copyField(referralCode, "Código de convite copiado.");
    } catch (error) {
      showError(error);
    }
  });

  copyLink.addEventListener("click", async () => {
    try {
      await copyField(referralLink, "Link de convite copiado.");
    } catch (error) {
      showError(error);
    }
  });

  return {
    refresh,
    reset() {
      ++session;
      ++listRequest;
      ++searchRequest;
      ++referralRequest;
      term = "";
      form.reset();
      results.replaceChildren();
      results.hidden = true;
      updateReferral();
      for (const [list, count] of Object.values(sections)) {
        document.querySelector(list).replaceChildren();
        document.querySelector(count).textContent = "";
      }
    },
  };
}
