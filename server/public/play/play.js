import { GRAPHICS_PROFILES, stageLayout } from "./graphics.js?v=2";

const game = document.querySelector("#game");
const stage = document.querySelector("#game-stage");
const message = document.querySelector("#game-message");
const status = document.querySelector("#status");
const retry = document.querySelector("#retry-game");
const quality = document.querySelector("#graphics-quality");
const classicQuality = document.querySelector("#classic-quality");
const switchMode = document.querySelector("#switch-game-mode");
const fullscreen = document.querySelector("#fullscreen");
const QUALITY_PREFERENCE = "bymr-graphics-quality";

let engine;
let player;
let chatSocket;
let generation = 0;
let operation;
let activeMode = "classic";
let layoutFrame;
let appliedScale;

try {
  const preference = localStorage.getItem(QUALITY_PREFERENCE);
  if (Object.hasOwn(GRAPHICS_PROFILES, preference)) quality.value = preference;
} catch {
  // The page can still run without local storage.
}

const graphicsProfile = () => GRAPHICS_PROFILES[quality.value] ?? GRAPHICS_PROFILES.performance;

function fitStage() {
  if (activeMode !== "classic") return;
  const { clientWidth: width, clientHeight: height } = game;
  const profile = graphicsProfile();
  // The self-hosted Ruffle build reads this cap for both its canvas and pointer coordinates.
  window.bymrRufflePixelRatioLimit = profile.pixelRatioLimit;
  const layout = stageLayout(width, height, window.devicePixelRatio, profile);
  if (!layout) return;
  const { stageWidth, stageHeight, gameScale, displayScale } = layout;
  const properties = displayScale === 1
    ? { left: Math.round((width - stageWidth) / 2) + "px", top: Math.round((height - stageHeight) / 2) + "px", transform: "none" }
    : { left: "50%", top: "50%", transform: "translate(-50%, -50%) scale(" + displayScale + ")" };
  properties.width = stageWidth + "px";
  properties.height = stageHeight + "px";
  for (const [property, value] of Object.entries(properties)) {
    if (stage.style[property] !== value) stage.style[property] = value;
  }
  if (player && appliedScale !== gameScale) {
    appliedScale = gameScale;
    player.ruffle().callExternalInterface("bymrGameScale", gameScale);
  }
  return gameScale;
}

function scheduleLayout() {
  if (layoutFrame !== undefined) return;
  layoutFrame = requestAnimationFrame(() => {
    layoutFrame = undefined;
    fitStage();
  });
}

new ResizeObserver(scheduleLayout).observe(game);
window.addEventListener("resize", scheduleLayout);
quality.addEventListener("change", () => {
  fitStage();
  player?.ruffle().callExternalInterface("bymrGameQuality", graphicsProfile().stageQuality);
  try {
    localStorage.setItem(QUALITY_PREFERENCE, quality.value);
  } catch {
    // The current page still uses the chosen quality.
  }
});

const gameWorkspace = document.querySelector("#game-workspace");
if (document.fullscreenEnabled && gameWorkspace.requestFullscreen) {
  fullscreen.hidden = false;
  fullscreen.addEventListener("click", async () => {
    const note = document.querySelector("#fullscreen-status");
    note.hidden = true;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await gameWorkspace.requestFullscreen();
    } catch {
      note.textContent = "A tela cheia está indisponível.";
      note.hidden = false;
    }
  });
  document.addEventListener("fullscreenchange", () => {
    fullscreen.textContent = document.fullscreenElement ? "Sair da tela cheia" : "Tela cheia";
    scheduleLayout();
  });
}

function loadEngine() {
  engine ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/play/ruffle/ruffle.js?v=2";
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      engine = undefined;
      reject(new Error("O player não pôde ser carregado."));
    };
    document.head.append(script);
  });
  return engine;
}

function showStatus(text, action) {
  status.textContent = text;
  retry.hidden = !action;
  retry.onclick = action ?? null;
  message.hidden = false;
}

window.bymrChatDisconnect = () => {
  const current = chatSocket;
  chatSocket = undefined;
  current?.close();
};

window.bymrChatConnect = (port) => {
  window.bymrChatDisconnect();
  const ruffle = player?.ruffle();
  if (!ruffle) return;
  const address = new URL("/play/chat", location.origin);
  if (address.protocol === "https:") {
    address.protocol = "wss:";
  } else {
    address.protocol = "ws:";
    address.port = port;
    address.pathname = "/";
  }
  const socket = new WebSocket(address);
  chatSocket = socket;
  socket.onopen = () => {
    if (chatSocket === socket) ruffle.callExternalInterface("bymrChatOpen");
  };
  socket.onmessage = ({ data }) => {
    if (chatSocket === socket) ruffle.callExternalInterface("bymrChatMessage", data);
  };
  socket.onclose = () => {
    if (chatSocket !== socket) return;
    chatSocket = undefined;
    ruffle.callExternalInterface("bymrChatClose", "Chat connection closed");
  };
};

window.bymrChatSend = (payload) => {
  if (chatSocket?.readyState === WebSocket.OPEN) chatSocket.send(payload);
};

export function stopGame() {
  ++generation;
  document.querySelector("#game-title").textContent = "Seu quintal";
  operation?.abort();
  operation = undefined;
  window.bymrChatDisconnect();
  player?.remove();
  player = undefined;
  appliedScale = undefined;
}

export function showGameEntry(options) {
  stopGame();
  activeMode = "classic";
  classicQuality.hidden = false;
  switchMode.textContent = "Quintal experimental";
  switchMode.disabled = false;
  switchMode.onclick = () => void startGame(options, "native");
  showStatus("Sua conta está conectada.", () => void startGame(options));
}

export async function startGame(options, mode = "classic") {
  const { requestPlayer, unauthorized } = options;
  stopGame();
  activeMode = mode;
  classicQuality.hidden = mode !== "classic";
  switchMode.textContent = mode === "classic" ? "Quintal experimental" : "Jogo completo";
  switchMode.onclick = () => void startGame(options, mode === "classic" ? "native" : "classic");
  switchMode.disabled = true;
  const { signal } = (operation = new AbortController());
  const current = generation;
  const restart = () => void startGame(options, mode);
  const expired = async () => {
    if (current !== generation) return;
    stopGame();
    const stopped = generation;
    if (await unauthorized() && stopped === generation) {
      showStatus("A sessão do jogo foi encerrada. Abra o jogo para continuar.", restart);
    }
  };
  showStatus("Carregando o jogo…");
  try {
    if (mode === "native") {
      const { openNativeYard } = await import("./native.js?v=1");
      if (signal.aborted) return;
      const { player: info } = await requestPlayer(signal);
      if (signal.aborted) return;
      await openNativeYard(info.token, signal, () => void expired());
      if (current === generation) message.hidden = true;
      return;
    }
    // Establish the logical stage and pixel ratio before Ruffle creates its canvas.
    const gameScale = fitStage();
    await loadEngine();
    if (current !== generation) return;
    const { player: info, language } = await requestPlayer(signal);
    if (current !== generation) return;
    player = window.RufflePlayer.newest().createPlayer();
    stage.append(player);
    window.bymrGameUnauthorized = () => queueMicrotask(expired);
    const currentScale = fitStage() ?? gameScale;
    const { stageQuality } = graphicsProfile();
    await player.ruffle().load({
      url: location.origin + "/play/game.swf?v=11",
      parameters: {
        serverUrl: location.origin + "/", webClient: "true", language,
        player: JSON.stringify(info), gameScale: currentScale, gameQuality: stageQuality,
      },
      allowScriptAccess: true,
      autoplay: "on",
      quality: stageQuality,
      unmuteOverlay: "hidden",
    });
    if (current === generation) {
      appliedScale = undefined;
      fitStage();
      const latestQuality = graphicsProfile().stageQuality;
      if (latestQuality !== stageQuality) player.ruffle().callExternalInterface("bymrGameQuality", latestQuality);
      message.hidden = true;
    }
  } catch (error) {
    if (current !== generation) return;
    if (error.status === 401 && !(await unauthorized())) return;
    if (current !== generation) return;
    stopGame();
    showStatus(error.status === 403 ? error.message : "Não foi possível carregar o jogo.", restart);
    console.error("Falha ao iniciar o jogo no navegador.", error);
  } finally {
    if (activeMode === mode && (current === generation || !operation)) switchMode.disabled = false;
  }
}
