import { element, heading, note } from "./panel-ui.js";

const roles = { admin: "Administração", moderator: "Moderação" };
const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const historySize = 200;

function messageItem(message) {
  const when = new Date(message.sentAt);
  const author = element("bdi", {}, message.username);
  const header = element("div", { className: "chat-message-header" },
    element("strong", {}, author),
    ...(Object.hasOwn(roles, message.role) ? [element("span", { className: "chat-role " + message.role }, roles[message.role])] : []),
    element("time", { dateTime: when.toISOString(), title: when.toLocaleString("pt-BR") }, timeFormat.format(when)));
  return element("li", {}, header, element("p", {}, message.text));
}

export function createChatFeed({ api, signal, onMessages, onError }) {
  let cursor;
  let history = [];
  let retryDelay = 1000;
  let status = "Conectando ao chat…";
  const listeners = new Set();
  const publish = (messages) => {
    for (const listener of listeners) listener(messages, status, cursor !== undefined);
  };
  async function receive() {
    while (!signal.aborted) {
      try {
        const initial = cursor === undefined;
        const response = await api(initial ? "chat" : "chat?after=" + encodeURIComponent(cursor));
        if (signal.aborted) return;
        cursor = response.cursor;
        retryDelay = 1000;
        history = [...history, ...response.messages].slice(-historySize);
        status = history.length ? "Conectado" : "Nenhuma mensagem ainda.";
        onMessages(response.messages, initial);
        publish(response.messages);
      } catch (error) {
        if (signal.aborted) return;
        if (error.status === 401) { onError(error); return; }
        status = "Reconectando ao chat…";
        publish([]);
        await new Promise((resolve) => setTimeout(resolve, retryDelay));
        retryDelay = Math.min(retryDelay * 2, 8000);
      }
    }
  }
  void receive();
  return {
    subscribe(listener) {
      listeners.add(listener);
      listener(history, status, cursor !== undefined);
      return () => listeners.delete(listener);
    },
  };
}

export function communityChat({ root, api, run, signal, chatFeed }) {
  const log = element("ol", { className: "chat-log", tabIndex: 0 });
  log.setAttribute("role", "log");
  log.setAttribute("aria-label", "Mensagens do chat");
  const input = element("input", { id: "chat-message", name: "message", maxLength: 200, required: true, autocomplete: "off" });
  const send = element("button", { type: "submit", className: "button primary", disabled: true }, "Enviar");
  const form = element("form", { className: "chat-compose" }, element("label", { htmlFor: input.id }, "Mensagem"), input, send);
  const status = note("Conectando ao chat…");
  status.setAttribute("role", "status");
  root.replaceChildren(heading("Chat"), element("section", { className: "panel panel-card chat-panel" }, status, log, form));

  let ready = false;
  let draft;
  let operationId;
  let sending = false;
  const updateSend = () => { send.disabled = sending || !ready; };

  form.addEventListener("submit", run(async (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || send.disabled) return;
    if (draft !== message) {
      draft = message;
      operationId = crypto.randomUUID();
    }

    sending = true;
    updateSend();
    try {
      await api("chat", "POST", { message, operationId });
      if (signal.aborted) return;
      if (input.value.trim() === message) input.value = "";
      draft = undefined;
      input.focus();
    } finally {
      sending = false;
      updateSend();
    }
  }));

  const unsubscribe = chatFeed.subscribe((messages, connection, connected) => {
    if (signal.aborted) return;
    ready = connected;
    updateSend();
    if (messages.length) {
      const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 32;
      log.append(...messages.map(messageItem));
      while (log.children.length > historySize) log.firstElementChild.remove();
      if (follow) log.scrollTop = log.scrollHeight;
    }
    if (status.textContent !== connection) status.textContent = connection;
  });
  signal.addEventListener("abort", unsubscribe, { once: true });
}
