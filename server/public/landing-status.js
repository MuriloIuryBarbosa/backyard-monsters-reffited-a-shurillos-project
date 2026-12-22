import { mountCarousel } from "./panel-carousel.js?v=1";

const carouselHost = document.querySelector("#landing-carousel");
const carouselController = new AbortController();
if (carouselHost) mountCarousel(carouselHost, carouselController.signal, "h1");
window.addEventListener("pagehide", (event) => { if (!event.persisted) carouselController.abort(); });

const registered = document.querySelector("#registered-players");
const online = document.querySelector("#online-players");
const feedback = document.querySelector("#server-status-feedback");
const numbers = new Intl.NumberFormat("pt-BR");
let loading = false;

async function refreshServerStatus() {
  if (loading || document.hidden) return;
  loading = true;
  try {
    const response = await fetch("/account/overview", {
      credentials: "omit",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("Server status unavailable");
    const data = await response.json();
    if (![data.registered, data.online].every(value => Number.isSafeInteger(value) && value >= 0)) {
      throw new Error("Invalid server counts");
    }
    registered.textContent = numbers.format(data.registered);
    online.textContent = numbers.format(data.online);
    feedback.hidden = true;
  } catch {
    feedback.hidden = false;
  } finally {
    loading = false;
  }
}

refreshServerStatus();
window.setInterval(refreshServerStatus, 30000);
document.addEventListener("visibilitychange", refreshServerStatus);
