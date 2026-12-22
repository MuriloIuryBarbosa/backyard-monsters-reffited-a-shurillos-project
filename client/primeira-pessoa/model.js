export const buildings = [
  { id: "townhall", name: "Centro da Cidade", description: "O coração do seu quintal. Melhore-o para experimentar a evolução de uma construção.", x: 0, z: 8, radius: 1.4, height: 3.8, image: "townhall" },
  { id: "stones", name: "Depósito de pedras", description: "Recolha pedras para melhorar seu Centro da Cidade.", x: -5, z: 7, radius: 1.1, height: 2.8, image: "silo" },
  { id: "goo", name: "Fábrica de gosma", description: "Recolha gosma para alimentar a incubação de monstros.", x: 5, z: 7, radius: 1.1, height: 2.8, image: "goo" },
  { id: "hatchery", name: "Incubadora", description: "Use gosma para incubar um pequeno monstro.", x: 4, z: 14, radius: 1.2, height: 3.2, image: "hatchery" },
];

export function newGame() {
  return { stones: 80, goo: 40, monsters: 0, townhallLevel: 1, readyAt: { stones: 0, goo: 0 }, hatchAt: 0 };
}

export function updateGame(state, now) {
  if (state.hatchAt && now >= state.hatchAt) {
    state.hatchAt = 0;
    state.monsters += 1;
    return "Um monstro nasceu!";
  }
  return "";
}

export function actionFor(state, id, now) {
  if (id === "stones" || id === "goo") {
    const remaining = Math.ceil((state.readyAt[id] - now) / 1000);
    if (remaining > 0) return `Produzindo: aguarde ${remaining} s.`;
    state[id] += 30;
    state.readyAt[id] = now + 8000;
    return "Você recolheu 30 recursos.";
  }
  if (id === "townhall") {
    const cost = state.townhallLevel * 50;
    if (state.stones < cost) return `São necessárias ${cost} pedras.`;
    state.stones -= cost;
    state.townhallLevel += 1;
    return `Centro da Cidade melhorado para o nível ${state.townhallLevel}!`;
  }
  if (id === "hatchery") {
    if (state.hatchAt) return "Já há um monstro em incubação.";
    if (state.goo < 30) return "São necessárias 30 de gosma.";
    state.goo -= 30;
    state.hatchAt = now + 8000;
    return "Incubação iniciada. Volte em 8 segundos.";
  }
  throw new Error(`Construção desconhecida: ${id}`);
}

export function canMove(x, z) {
  return Math.abs(x) < 11 && z > -2 && z < 20 &&
    buildings.every((building) => Math.hypot(x - building.x, z - building.z) > building.radius + 0.35);
}

export function targetBuilding(x, z, angle) {
  return buildings.map((building) => {
    const dx = building.x - x;
    const dz = building.z - z;
    const distance = Math.hypot(dx, dz);
    const difference = Math.atan2(Math.sin(Math.atan2(dx, dz) - angle), Math.cos(Math.atan2(dx, dz) - angle));
    return { building, distance, difference };
  }).filter((item) => item.distance < item.building.radius + 2.3 && Math.abs(item.difference) < 0.45)
    .sort((a, b) => a.distance - b.distance)[0]?.building;
}
