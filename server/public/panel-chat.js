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

export function communityChat({ root, api, run, signal }) {
  const log = element("ol", { className: "chat-log", tabIndex: 0 });
  log.setAttribute("role", "log");
  log.setAttribute("aria-label", "Mensagens do chat");
  const input = element("input", { id: "chat-message", name: "message", maxLength: 200, required: true, autocomplete: "off" });
  const send = element("button", { type: "submit", className: "button primary", disabled: true }, "Enviar");
  const form = element("form", { className: "chat-compose" }, element("label", { htmlFor: input.id }, "Mensagem"), input, send);
  const status = note("Conectando ao chat…");
  status.setAttribute("role", "status");
  root.replaceChildren(heading("Chat"), element("section", { className: "panel panel-card chat-panel" }, status, log, form));

  let cursor;
  let draft;
  let operationId;
  let sending = false;
  let retryDelay = 1000;

  const updateSend = () => { send.disabled = sending || cursor === undefined; };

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

  async function receive() {
    while (!signal.aborted) {
      try {
        const response = await api(cursor === undefined ? "chat" : "chat?after=" + encodeURIComponent(cursor));
        if (signal.aborted) return;
        cursor = response.cursor;
        updateSend();
        retryDelay = 1000;
        if (response.messages.length) {
          const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 32;
          log.append(...response.messages.map(messageItem));
          while (log.children.length > historySize) log.firstElementChild.remove();
          if (follow) log.scrollTop = log.scrollHeight;
        }
        const onlineStatus = log.children.length ? "Conectado" : "Nenhuma mensagem ainda.";
        if (status.textContent !== onlineStatus) status.textContent = onlineStatus;
      } catch (error) {
        if (signal.aborted) return;
        if (error.status === 401) {
          await run(() => { throw error; })();
          return;
        }
        status.textContent = "Reconectando ao chat…";
        await new Promise((resolve) => setTimeout(resolve, retryDelay));
        retryDelay = Math.min(retryDelay * 2, 8000);
      }
    }
  }

  void receive();
}
