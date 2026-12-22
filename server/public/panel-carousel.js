import { element, number } from "./panel-ui.js";

const fallback = { title: "Quintal dos Monstros", subtitle: "Construa seu quintal e defenda seu território." };
const defaultArtwork = "/brand/fortaleza-qdm.jpg";
const carouselRoute = "launcher-carousel";

export function webLink(value) {
  if (!/^https?:\/\//i.test(value ?? "")) return null;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function carouselImageUrl(base64) {
  if (typeof base64 !== "string" || base64.length > 800_000) throw new Error("Imagem indisponível.");
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
}

export const carouselImagePath = (route, slide) => `${route}/${slide.slot}/image?revision=${slide.revision}`;

export async function publicPanelApi(path, signal) {
  const response = await fetch("/account/" + path, { credentials: "omit", signal });
  if (!response.ok) throw new Error("Dados do servidor indisponíveis.");
  return response.json();
}

export function mountCarousel(host, signal, headingTag = "h2") {
  const image = element("img", { className: "news-carousel-image", src: defaultArtwork, alt: "", width: 1536, height: 1024 });
  const title = element(headingTag, { className: "news-carousel-title" }, fallback.title);
  const subtitle = element("p", { className: "news-carousel-subtitle" }, fallback.subtitle);
  const link = element("a", { className: "button primary", target: "_blank", rel: "noopener noreferrer", hidden: true });
  const body = element("div", { className: "news-carousel-copy", ariaLive: "off" }, title, subtitle, link);
  const previous = element("button", { className: "button carousel-arrow", type: "button", ariaLabel: "Notícia anterior" }, "‹");
  const next = element("button", { className: "button carousel-arrow", type: "button", ariaLabel: "Próxima notícia" }, "›");
  const indicators = element("div", { className: "carousel-indicators" });
  const pause = element("button", { className: "button carousel-pause", type: "button" }, "Pausar");
  const controls = element("div", { className: "carousel-controls", hidden: true }, previous, indicators, next, pause);
  const root = element("section", { className: "news-carousel", ariaLabel: "Notícias do servidor" },
    element("div", { className: "news-carousel-stage" }, image, body), controls);
  root.setAttribute("aria-roledescription", "carrossel");
  host.replaceChildren(root);

  const images = new Map();
  const loadingImages = new Set();
  let slides = [], index = 0, loading = false;
  let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const key = (slide) => `${slide.slot}:${slide.revision}`;

  function pauseLabel() {
    pause.textContent = paused ? "Reproduzir" : "Pausar";
    pause.setAttribute("aria-label", paused ? "Reproduzir carrossel" : "Pausar carrossel");
  }

  async function loadImage(slide) {
    const id = key(slide);
    if (loadingImages.has(id)) return;
    loadingImages.add(id);
    try {
      const { imageBase64 } = await publicPanelApi(carouselImagePath(carouselRoute, slide), signal);
      if (signal.aborted || !slides.some((item) => key(item) === id)) return;
      const url = carouselImageUrl(imageBase64);
      images.set(id, url);
      if (slides[index] && key(slides[index]) === id) image.src = url;
    } catch {
      // Keep the server's default artwork if an individual image is unavailable.
    } finally {
      loadingImages.delete(id);
    }
  }

  function display(announce = false) {
    const slide = slides[index] ?? fallback;
    body.setAttribute("aria-live", announce ? "polite" : "off");
    title.textContent = slide.title;
    subtitle.textContent = slide.subtitle ?? "";
    subtitle.hidden = !slide.subtitle;
    const target = webLink(slide.linkUrl);
    link.hidden = !target;
    if (target) { link.href = target; link.textContent = slide.linkText || "Saiba mais"; }
    else link.removeAttribute("href");
    image.src = slide.hasImage && images.has(key(slide)) ? images.get(key(slide)) : defaultArtwork;
    if (slide.hasImage && !images.has(key(slide))) void loadImage(slide);
    controls.hidden = slides.length <= 1;
    [...indicators.children].forEach((button, i) => button.setAttribute("aria-current", String(i === index)));
  }

  function select(nextIndex, announce = true) {
    if (!slides.length) return;
    index = (nextIndex + slides.length) % slides.length;
    display(announce);
  }

  async function refresh() {
    if (loading || signal.aborted || document.hidden) return;
    loading = true;
    try {
      const { slides: received } = await publicPanelApi(carouselRoute, signal);
      if (signal.aborted) return;
      const updated = received.filter((slide) => slide.active && slide.slot >= 1 && slide.slot <= 5)
        .sort((a, b) => a.slot - b.slot).slice(0, 5);
      if (updated.map(key).join() === slides.map(key).join()) {
        const slide = slides[index];
        if (slide?.hasImage && !images.has(key(slide))) void loadImage(slide);
        return;
      }
      const selectedSlot = slides[index]?.slot;
      slides = updated;
      index = Math.max(0, slides.findIndex((slide) => slide.slot === selectedSlot));
      indicators.replaceChildren(...slides.map((slide, i) => {
        const dot = element("button", { className: "button carousel-indicator", type: "button", ariaLabel: "Exibir " + slide.title }, String(i + 1));
        dot.addEventListener("click", () => select(i));
        return dot;
      }));
      display();
      const activeKeys = new Set(slides.filter((slide) => slide.hasImage).map(key));
      for (const [id, url] of images) if (!activeKeys.has(id)) { URL.revokeObjectURL(url); images.delete(id); }
    } catch {
      // Retain the last successful feed and the built-in welcome slide offline.
    } finally {
      loading = false;
    }
  }

  previous.addEventListener("click", () => select(index - 1));
  next.addEventListener("click", () => select(index + 1));
  pause.addEventListener("click", () => { paused = !paused; pauseLabel(); });
  pauseLabel();
  void refresh();
  const rotation = setInterval(() => {
    if (!paused && !document.hidden && slides.length > 1 && !root.matches(":hover") && !root.contains(document.activeElement))
      select(index + 1, false);
  }, 8000);
  const poll = setInterval(refresh, 30_000);
  signal.addEventListener("abort", () => {
    clearInterval(rotation);
    clearInterval(poll);
    for (const url of images.values()) URL.revokeObjectURL(url);
    images.clear();
  }, { once: true });
}

export function mountPublicCounters(host, signal) {
  const registered = element("strong", {}, "—");
  const online = element("strong", {}, "—");
  host.replaceChildren(
    element("div", { className: "panel-stat" }, element("span", { className: "secondary" }, "Contas cadastradas"), registered),
    element("div", { className: "panel-stat" }, element("span", { className: "secondary" }, "Jogadores online"), online));
  let loading = false;
  async function update() {
    if (loading || signal.aborted || document.hidden) return;
    loading = true;
    try {
      const result = await publicPanelApi("overview", signal);
      if (signal.aborted) return;
      if (![result.registered, result.online].every((value) => Number.isSafeInteger(value) && value >= 0)) return;
      registered.textContent = number(result.registered);
      online.textContent = number(result.online);
    } catch {
      // Keep the last confirmed counts if the connection is interrupted.
    } finally { loading = false; }
  }
  void update();
  const timer = setInterval(update, 30_000);
  signal.addEventListener("abort", () => clearInterval(timer), { once: true });
}
