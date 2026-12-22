import { actionFor, buildings, canMove, newGame, targetBuilding, updateGame } from "./model.js";

const $ = (id) => document.getElementById(id);
const canvas = $("view");
const ctx = canvas.getContext("2d");
const state = newGame();
const player = { x: 0, z: 0, angle: 0 };
const keys = new Set();
const images = {};
let started = false;
let selected = null;
let last = performance.now();
let message = "";

const sources = {
  grass: "assets/grass.png",
  townhall: "assets/townhall.png",
  silo: "assets/silo.png",
  goo: "assets/goo.png",
  hatchery: "assets/hatchery.png",
  monster: "assets/monster.png",
};

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Não foi possível carregar ${src}.`));
    image.src = src;
  });
}

function resize() {
  canvas.width = window.innerWidth * Math.min(devicePixelRatio, 2);
  canvas.height = window.innerHeight * Math.min(devicePixelRatio, 2);
}

function draw() {
  const w = canvas.width, h = canvas.height, horizon = h * 0.46;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#83b4af");
  sky.addColorStop(1, "#dce0aa");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizon);
  ctx.fillStyle = "#66865e";
  ctx.beginPath();
  ctx.moveTo(0, horizon);
  for (let x = 0; x <= w + 20; x += 20) {
    ctx.lineTo(x, horizon - h * (0.03 + 0.018 * Math.sin(x / w * 12 + player.angle)));
  }
  ctx.lineTo(w, horizon);
  ctx.fill();
  ctx.fillStyle = "#557641";
  ctx.fillRect(0, horizon, w, h - horizon);
  const pattern = ctx.createPattern(images.grass, "repeat");
  ctx.save();
  ctx.translate(-player.x * 15, horizon - player.z * 8);
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = pattern;
  ctx.fillRect(-w, 0, w * 3, h);
  ctx.restore();

  const focal = w * 0.75;
  const sprites = buildings.map((building) => ({ ...building }))
    .concat(state.monsters ? [{ x: -3, z: 12, height: 1.3, image: "monster" }] : []);
  const visible = sprites.map((sprite) => {
    const dx = sprite.x - player.x, dz = sprite.z - player.z;
    return { sprite, depth: dx * Math.sin(player.angle) + dz * Math.cos(player.angle),
      side: dx * Math.cos(player.angle) - dz * Math.sin(player.angle) };
  }).filter((item) => item.depth > 0.2).sort((a, b) => b.depth - a.depth);
  for (const { sprite, depth, side } of visible) {
    const image = images[sprite.image];
    const size = focal * sprite.height / depth;
    const width = size * image.width / image.height;
    const x = w / 2 + side * focal / depth;
    const bottom = horizon + focal * 1.15 / depth;
    ctx.drawImage(image, x - width / 2, bottom - size, width, size);
  }
}

function renderHud() {
  $("stones").textContent = state.stones;
  $("goo").textContent = state.goo;
  $("monsters").textContent = state.monsters;
  if (selected) {
    const now = performance.now();
    $("building-status").textContent = selected.id === "townhall" ? `Nível ${state.townhallLevel} · melhoria: ${state.townhallLevel * 50} pedras` :
      selected.id === "hatchery" ? (state.hatchAt ? `Incubando: ${Math.max(0, Math.ceil((state.hatchAt - now) / 1000))} s` : "Incubação: 30 de gosma") :
      (state.readyAt[selected.id] > now ? `Produzindo: ${Math.ceil((state.readyAt[selected.id] - now) / 1000)} s` : "Pronto para recolher");
  }
}

function closePanel() {
  selected = null;
  $("panel").hidden = true;
  $("feedback").textContent = "";
}

function openPanel(building) {
  selected = building;
  document.exitPointerLock();
  keys.clear();
  $("panel").hidden = false;
  $("building-name").textContent = building.name;
  $("building-description").textContent = building.description;
  $("action").textContent = building.id === "townhall" ? "Melhorar" : building.id === "hatchery" ? "Incubar monstro" : "Recolher";
  $("feedback").textContent = "";
  renderHud();
}

function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (started && !selected) {
    player.angle += ((keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0)) * dt * 1.8;
    const forward = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const side = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    const length = Math.hypot(forward, side) || 1;
    const dx = (Math.sin(player.angle) * forward + Math.cos(player.angle) * side) / length * dt * 4;
    const dz = (Math.cos(player.angle) * forward - Math.sin(player.angle) * side) / length * dt * 4;
    if (canMove(player.x + dx, player.z)) player.x += dx;
    if (canMove(player.x, player.z + dz)) player.z += dz;
  }
  const update = updateGame(state, now);
  if (update) message = update;
  const target = targetBuilding(player.x, player.z, player.angle);
  $("prompt").textContent = started && !selected ? (target ? `[E] ${target.name}` : message) : "";
  renderHud();
  draw();
  requestAnimationFrame(frame);
}

window.addEventListener("resize", resize);
window.addEventListener("blur", () => keys.clear());
document.addEventListener("mousemove", (event) => {
  if (document.pointerLockElement === canvas && !selected) player.angle += event.movementX * 0.0025;
});
document.addEventListener("keydown", (event) => {
  if (!started) return;
  if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyE"].includes(event.code)) event.preventDefault();
  keys.add(event.code);
  if (event.code === "KeyE" && !event.repeat && !selected) {
    const target = targetBuilding(player.x, player.z, player.angle);
    if (target) openPanel(target);
  }
  if (event.code === "Escape" && selected) closePanel();
});
document.addEventListener("keyup", (event) => keys.delete(event.code));
canvas.addEventListener("click", () => { if (started && !selected) canvas.requestPointerLock(); });
$("start").addEventListener("click", () => {
  started = true;
  $("intro").hidden = true;
  canvas.requestPointerLock();
});
$("close").addEventListener("click", closePanel);
$("action").addEventListener("click", () => {
  if (selected) $("feedback").textContent = actionFor(state, selected.id, performance.now());
  renderHud();
});

try {
  await Promise.all(Object.entries(sources).map(async ([name, src]) => { images[name] = await loadImage(src); }));
  resize();
  requestAnimationFrame(frame);
} catch (error) {
  $("error").textContent = `${error.message} Abra o protótipo pelo servidor local descrito no README.`;
  $("error").hidden = false;
}
