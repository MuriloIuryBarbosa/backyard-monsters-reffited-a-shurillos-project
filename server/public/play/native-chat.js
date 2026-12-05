export function connectYardChat(chat, signal) {
  const details = document.getElementById("yard-chat");
  details.open = false;
  details.hidden = !chat;
  if (!chat) return;

  const status = document.getElementById("yard-chat-status");
  const log = document.getElementById("yard-chat-log");
  const form = document.getElementById("yard-chat-form");
  const input = form.elements.message;
  const button = form.querySelector("button");
  const { userId, token, channel, port } = chat;
  let socket;
  let ready = false;
  let heartbeat;

  log.replaceChildren();
  status.textContent = "";
  form.reset();
  button.disabled = true;

  function display(message) {
    const row = document.createElement("p");
    const author = document.createElement("strong");
    author.textContent = message.displayName || "Servidor";
    row.append(author, " " + message.body);
    log.append(row);
    while (log.childElementCount > 75) log.firstElementChild.remove();
    log.scrollTop = log.scrollHeight;
  }

  function close() {
    ready = false;
    button.disabled = true;
    clearInterval(heartbeat);
    const current = socket;
    socket = undefined;
    current?.close();
  }

  function connect() {
    const url = new URL("/play/chat", location.origin);
    if (url.protocol === "https:") {
      url.protocol = "wss:";
    } else {
      url.protocol = "ws:";
      url.port = port;
      url.pathname = "/";
    }
    const current = socket = new WebSocket(url);
    const send = (message) => current.send(JSON.stringify(message));
    status.textContent = "Conectando ao chat…";
    current.addEventListener("open", () => send({ type: "auth", userId, token }));
    current.addEventListener("message", ({ data }) => {
      if (socket !== current) return;
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      switch (message.type) {
        case "auth_ok":
          send({ type: "join", channel });
          break;
        case "joined":
          if (message.channel !== channel) break;
          log.replaceChildren();
          for (const entry of message.history ?? []) display(entry);
          status.textContent = "";
          ready = true;
          button.disabled = false;
          heartbeat = setInterval(() => send({ type: "ping" }), 25_000);
          break;
        case "message":
          if (message.channel === channel) display(message);
          break;
        case "error":
          status.textContent = message.code === "rate_limited"
            ? "Aguarde antes de enviar outra mensagem." : "O chat não aceitou a solicitação.";
          break;
      }
    });
    current.addEventListener("close", () => {
      if (socket !== current) return;
      close();
      status.textContent = "Chat desconectado. Feche e abra o painel para reconectar.";
    });
  }

  details.addEventListener("toggle", () => {
    if (details.open && !socket) connect();
    if (!details.open) close();
  }, { signal });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!ready || socket?.readyState !== WebSocket.OPEN || !message) return;
    status.textContent = "";
    socket.send(JSON.stringify({ type: "say", channel, message }));
    form.reset();
    input.focus();
  }, { signal });
  signal.addEventListener("abort", () => {
    close();
    details.open = false;
  }, { once: true });
}
