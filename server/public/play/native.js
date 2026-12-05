import { createYardScene } from "./yard-scene.js?v=1";
import { connectYardChat } from "./native-chat.js?v=1";

const find = (id) => document.getElementById(id);
const labels = {
  1: "Quebrador de Gravetos", 2: "Polidor de Pedras", 3: "Amassador de Massinha", 4: "Fábrica de Gosma",
  5: "Lançador", 6: "Silo", 7: "Cogumelo", 8: "Armário de Monstros", 9: "Trituradora de Monstros",
  10: "Planejador de Quintal", 11: "Sala de Mapas", 12: "Loja Geral", 13: "Incubadora", 14: "Prefeitura",
  15: "Alojamento", 16: "Centro de Controle de Incubadoras", 17: "Bloco de Madeira", 18: "Bloco de Pedra",
  19: "Isca de Monstros Selvagens", 20: "Torre de Canhão", 21: "Torre de Atirador", 22: "Bunker de Monstros",
  23: "Torre Laser", 24: "Armadilha", 25: "Torre Tesla", 26: "Academia de Monstros", 27: "Cavalo de Troia",
  51: "Catapulta", 112: "Posto Avançado", 113: "Rádio", 114: "Jaula do Campeão", 115: "Torre Antiaérea",
  116: "Laboratório de Monstros", 117: "Armadilha Pesada", 118: "Torre de Trilho", 119: "Câmara do Campeão",
  127: "Portal do Inferno", 128: "Alojamento com Bunker",
};
const resourceNames = { r1: "Gravetos", r2: "Pedras", r3: "Massinha", r4: "Gosma" };
const format = new Intl.NumberFormat("pt-BR");
const buildingName = (building) => labels[building.type] ?? "Construção " + building.type;

function yardClient(token, signal) {
  return async (method, input) => {
    const headers = { Authorization: "Bearer " + token };
    if (input) headers["Content-Type"] = "application/json";
    const response = await fetch("/account/game/yard", {
      method, signal, headers, body: input ? JSON.stringify(input) : undefined,
    });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || "Não foi possível acessar o quintal.");
      error.status = response.status;
      throw error;
    }
    return data;
  };
}

export async function openNativeYard(token, signal, unauthorized) {
  const request = yardClient(token, signal);
  const { yard: initialYard, chat } = await request("POST");
  if (signal.aborted) return;
  const root = find("native-yard");
  const feedback = find("yard-feedback");
  const guide = find("yard-guide");
  const buildingSelect = find("yard-buildings");
  const resources = find("yard-resources");
  const swapButton = find("yard-swap");
  const collectButton = find("yard-collect");
  const refreshButton = find("yard-refresh");
  let yard = initialYard;
  let selected = "";
  let choosingSwap = false;
  let busy = false;

  root.hidden = false;
  signal.addEventListener("abort", () => { root.hidden = true; }, { once: true });
  const scene = createYardScene(find("yard-canvas"), select, signal);

  function note(text = "", error = false) {
    feedback.textContent = text;
    feedback.hidden = !text;
    feedback.classList.toggle("error", error);
  }

  function render() {
    const building = yard.buildings.find(({ id }) => id === selected);
    const matches = building?.group >= 0
      ? yard.buildings.filter(({ id, group }) => id !== selected && group === building.group)
      : [];
    swapButton.hidden = !matches.length;
    swapButton.textContent = choosingSwap ? "Cancelar troca" : "Trocar posição";
    collectButton.hidden = !building?.collectible || choosingSwap;
    collectButton.textContent = building?.collectible ? "Coletar " + format.format(building.collectible) : "Coletar";
    for (const control of [buildingSelect, swapButton, collectButton, refreshButton]) control.disabled = busy;
    buildingSelect.value = building?.id ?? "";
    guide.textContent = yard.locked ? "Seu quintal está sob ataque. Você pode consultar o layout."
      : choosingSwap ? "Selecione a outra construção destacada para trocar as posições."
      : building ? buildingName(building) + " · Nível " + building.level +
        (building.damaged ? " · Danificada" : building.underWork ? " · Em obras" : "")
      : "Arraste para mover a câmera ou use as setas. Selecione uma construção para ver as ações.";
    scene.highlight(selected, choosingSwap ? matches.map(({ id }) => id) : []);
  }

  function replaceYard(next) {
    yard = next;
    find("game-title").textContent = "Seu quintal · Nível " + yard.level;
    if (!yard.buildings.some(({ id }) => id === selected)) selected = "";
    const options = yard.buildings.map((building) => new Option(
      buildingName(building) + " · Nv. " + building.level + " · " + building.id, building.id,
    ));
    buildingSelect.replaceChildren(new Option("Selecionar construção", ""), ...options);
    resources.replaceChildren(...yard.resources.map(({ key, amount, capacity }) => {
      const indicator = document.createElement("li");
      indicator.dataset.resource = key;
      indicator.title = resourceNames[key] + " · capacidade " + format.format(capacity);
      const label = document.createElement("span");
      label.textContent = resourceNames[key];
      const value = document.createElement("strong");
      value.textContent = format.format(amount);
      indicator.append(label, value);
      return indicator;
    }));
    scene.setBuildings(yard.buildings);
    render();
  }

  async function perform(input, successMessage) {
    if (busy) return;
    busy = true;
    choosingSwap = false;
    note();
    render();
    try {
      const updated = await request(input ? "PATCH" : "GET", input && { ...input, revision: yard.revision });
      if (!signal.aborted) {
        replaceYard(updated);
        if (successMessage) note(successMessage);
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 401) {
        unauthorized();
        return;
      }
      note(error.message, true);
      if (error.status === 409) {
        try {
          const latest = await request("GET");
          if (!signal.aborted) replaceYard(latest);
        } catch (refreshError) {
          if (!signal.aborted && refreshError.status === 401) unauthorized();
        }
      }
    } finally {
      busy = false;
      if (!signal.aborted) render();
    }
  }

  function select(id) {
    if (busy) return;
    if (choosingSwap && id && id !== selected) {
      const source = yard.buildings.find((building) => building.id === selected);
      const target = yard.buildings.find((building) => building.id === id);
      if (target?.group !== source?.group) {
        note("Escolha uma das construções destacadas.", true);
        render();
        return;
      }
      void perform({ action: "swap", building: selected, target: id }, "Posições salvas no servidor.");
      return;
    }
    selected = id;
    choosingSwap = false;
    note();
    render();
  }

  buildingSelect.addEventListener("change", () => select(buildingSelect.value), { signal });
  swapButton.addEventListener("click", () => {
    choosingSwap = !choosingSwap;
    note();
    render();
  }, { signal });
  collectButton.addEventListener("click", () => void perform({ action: "collect", building: selected }, "Recursos guardados no silo."), { signal });
  refreshButton.addEventListener("click", () => void perform(undefined, "Quintal atualizado."), { signal });
  find("yard-center").addEventListener("click", scene.center, { signal });
  find("yard-zoom-in").addEventListener("click", () => scene.zoomBy(1.25), { signal });
  find("yard-zoom-out").addEventListener("click", () => scene.zoomBy(0.8), { signal });
  replaceYard(yard);
  note();
  connectYardChat(chat, signal);
}
