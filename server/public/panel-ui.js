export const number = new Intl.NumberFormat("pt-BR").format;

export function element(tag, properties = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, properties);
  node.append(...children);
  return node;
}

export const heading = (title, level = "h2") => element(level, {}, title);
export const note = (text) => element("p", { className: "secondary" }, text);
export const card = (...children) => element("div", { className: "panel panel-card" }, ...children);
export const actions = (...children) => element("div", { className: "row-actions" }, ...children);
export const link = (label, href) => element("a", { className: "button", href }, label);

export function field(label, type, name, properties = {}) {
  const input = element("input", { type, name, required: true, ...properties });
  return element("label", {}, label, input);
}

export function action(label, run, { disabled = false, primary = false } = {}) {
  const button = element("button", {
    type: "button", className: "button" + (primary ? " primary" : ""), disabled,
  }, label);
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await run();
    } finally {
      button.disabled = disabled;
    }
  });
  return button;
}

export function form(fields, label, onSubmit) {
  const submit = element("button", { type: "submit", className: "button primary" }, label);
  const node = element("form", { className: "panel panel-card" }, ...fields, submit);
  node.addEventListener("submit", async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(node)), node.elements);
    } finally {
      submit.disabled = false;
    }
  });
  return node;
}

export function pageControls(page, hasMore, load) {
  return element("div", { className: "pagination" },
    action("Anterior", () => load(page - 1), { disabled: page <= 1 }),
    note("Página " + page),
    action("Próxima", () => load(page + 1), { disabled: !hasMore }));
}

export function choices(options, selected, change) {
  return element("div", { className: "panel-tabs" }, ...Object.entries(options).map(([id, label]) => {
    const button = action(label, () => change(id), { disabled: id === selected });
    button.setAttribute("aria-pressed", String(id === selected));
    return button;
  }));
}

export function stats(values) {
  return element("div", { className: "panel-stats" }, ...values.map(([label, value]) =>
    element("div", { className: "panel-stat" }, note(label), element("strong", {}, number(value)))));
}

export function dateTime(value) {
  if (!value) return "—";
  return new Date(typeof value === "number" ? value * 1000 : value).toLocaleString("pt-BR", {
    dateStyle: "short", timeStyle: "short",
  });
}

export function localInput(seconds) {
  const date = new Date(seconds * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export const epoch = (value) => Math.floor(new Date(value).getTime() / 1000);
export const yardName = (type) => ({ main: "Quintal principal", outpost: "Posto avançado", inferno: "Inferno" })[type] ?? type;
