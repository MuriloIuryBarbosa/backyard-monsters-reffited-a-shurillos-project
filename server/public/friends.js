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
  const referralPromotion = document.querySelector("#friend-referral-promotion");
  const copyCode = document.querySelector("#copy-friend-code");
  const copyLink = document.querySelector("#copy-friend-link");
  const selectAll = document.querySelector("#select-all-gifts");
  const sendSelected = document.querySelector("#send-selected-gifts");
  const sendAll = document.querySelector("#send-all-gifts");
  const selectionSummary = document.querySelector("#gift-selection-summary");
  const selectedGifts = new Set();
  let eligibleGifts = new Map();
  let sendingGifts = false;
  let term = "";
  let listRequest = 0;
  let searchRequest = 0;
  let referralRequest = 0;
  let session = 0;

  const respond = (player, accept) => ({ request_id: player.request_id, accept });
  const target = (player) => ({ userid: player.user_id });

  function updateGiftControls() {
    const count = selectedGifts.size;
    selectAll.disabled = sendingGifts || !eligibleGifts.size;
    selectAll.textContent = count && count === eligibleGifts.size ? "Limpar seleção" : "Selecionar todos";
    sendSelected.disabled = sendingGifts || !count;
    sendAll.disabled = sendingGifts || !eligibleGifts.size;
    sendSelected.textContent = `Enviar presentes (${count})`;
    selectionSummary.textContent = `${count} ${count === 1 ? "selecionado" : "selecionados"} · ${eligibleGifts.size} ${eligibleGifts.size === 1 ? "disponível" : "disponíveis"}`;
    for (const input of document.querySelectorAll("[data-gift-select]")) {
      const id = Number(input.value);
      input.checked = selectedGifts.has(id);
      input.disabled = sendingGifts || !eligibleGifts.has(id);
    }
    for (const control of document.querySelectorAll("[data-gift-send]")) {
      control.disabled = sendingGifts || !eligibleGifts.has(Number(control.dataset.giftSend));
    }
  }

  async function sendGifts(recipients) {
    if (sendingGifts || !recipients.length) return;
    const destination = recipients.length === 1 ? recipients[0].username : `${recipients.length} amigos`;
    if (!window.confirm(`Enviar um presente misterioso para ${destination}?`)) return;
    const activeSession = session;
    sendingGifts = true;
    updateGiftControls();
    let sent = 0;
    const failures = [];
    try {
      for (const player of recipients) {
        if (activeSession !== session) return;
        feedback(`Enviando presentes… ${sent} de ${recipients.length} confirmados`);
        try {
          const result = await api("friends/gift", "POST", target(player));
          if (activeSession !== session) return;
          if (!result?.gift_id) { failures.push(`${player.username}: envio não confirmado`); break; }
          selectedGifts.delete(player.user_id);
          eligibleGifts.delete(player.user_id);
          sent++;
        } catch (error) {
          if (activeSession !== session) return;
          if (error.status === 401) { showError(error); return; }
          failures.push(`${player.username}: ${error.message}`);
          if (!error.status || error.status === 429 || error.status >= 500) break;
        }
      }
      await listFriends();
      if (activeSession === session) feedback(`${sent} de ${recipients.length} presentes enviados.${failures.length ? " " + failures.join(" · ") : ""}`, sent !== recipients.length);
    } finally {
      if (activeSession === session) {
        sendingGifts = false;
        updateGiftControls();
      }
    }
  }

  selectAll.addEventListener("click", () => {
    const allSelected = selectedGifts.size === eligibleGifts.size;
    selectedGifts.clear();
    if (!allSelected) for (const id of eligibleGifts.keys()) selectedGifts.add(id);
    updateGiftControls();
  });
  sendSelected.addEventListener("click", () => void sendGifts([...selectedGifts].map((id) => eligibleGifts.get(id)).filter(Boolean)));
  sendAll.addEventListener("click", () => void sendGifts([...eligibleGifts.values()]));

  function updateReferral(data = null) {
    referralCode.value = data?.code ?? "";
    referralLink.value = data?.inviteLink ?? "";
    referralCount.textContent = String(data?.invites ?? 0);
    referralShiny.textContent = shinyFormatter.format(data?.shinyEarned ?? 0);
    referralPromotion.textContent = !data ? "Carregando campanha de indicação." : data.enabled
      ? `Cada cadastro confirmado rende ${shinyFormatter.format(data.reward)} Shiny para sua conta.`
      : "A campanha de Shiny por indicação está pausada.";
  }

  async function copyField(input, copiedMessage) {
    if (!input.value) {
      feedback("Seu convite ainda não carregou. Use Atualizar para tentar novamente.", true);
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

  function playerRow(list, player, actions, state, giftSelection = false) {
    const row = document.createElement("li");
    row.className = "friend-row";
    const info = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = player.username;
    const details = document.createElement("span");
    details.className = "secondary";
    const level = player.level > 0 ? "Nível " + player.level : "Sem quintal";
    details.textContent = [level, player.online ? "Online" : "Offline", state].filter(Boolean).join(" · ");
    if (giftSelection) {
      const selection = document.createElement("label");
      selection.className = "gift-choice";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = String(player.user_id);
      input.dataset.giftSelect = "";
      input.setAttribute("aria-label", `Selecionar presente para ${player.username}`);
      input.addEventListener("change", () => {
        if (input.checked) selectedGifts.add(player.user_id);
        else selectedGifts.delete(player.user_id);
        updateGiftControls();
      });
      selection.append(input, name);
      info.append(selection, details);
    } else info.append(name, details);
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
      eligibleGifts = new Map(data.friends.filter((player) => !(player.gift_ready_at > Date.now() / 1000)).map((player) => [player.user_id, player]));
      for (const id of selectedGifts) if (!eligibleGifts.has(id)) selectedGifts.delete(id);
      for (const [group, [selector, count, emptyMessage]] of Object.entries(sections)) {
        const list = document.querySelector(selector);
        const players = data[group];
        document.querySelector(count).textContent = players.length;
        list.replaceChildren();
        if (!players.length) empty(list, emptyMessage);
        for (const player of players) {
          const cooling = player.gift_ready_at > Date.now() / 1000;
          const giftButton = button("Enviar presente", () => sendGifts([player]), { disabled: cooling });
          giftButton.dataset.giftSend = String(player.user_id);
          const actions = group === "incoming" ? acceptOrDecline(player)
            : group === "outgoing" ? [cancelRequest(player)]
              : [giftButton,
                action("Remover amigo", "remove", target(player), player.username + " saiu da sua lista de amigos.", {
                  danger: true,
                  confirm: "Remover " + player.username + " da sua lista de amigos?",
                })];
          const status = group === "friends" ? cooling
            ? "Próximo presente em " + new Date(player.gift_ready_at * 1000).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
            : "Presente disponível" : "";
          playerRow(list, player, actions, status, group === "friends");
        }
      }
      updateGiftControls();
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

  document.querySelector("#generate-friend-invite").addEventListener("click", () => {
    feedback();
    void loadReferral();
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
      selectedGifts.clear();
      eligibleGifts.clear();
      sendingGifts = false;
      updateGiftControls();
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
