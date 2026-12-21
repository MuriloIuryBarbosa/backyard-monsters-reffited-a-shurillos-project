import { molochTribes } from "../../../game-data/tribes/inferno/molochTribes.js";
import { MapRoom2 } from "../../../enums/MapRoom.js";
import { generateBaseId } from "../../../utils/generateBaseId.js";

const templates = molochTribes.filter(tribe => Number(tribe.baseid) >= 214);

export const isInfernoMap2BaseId = (baseid: string) => /^2\d{14}$/.test(baseid);

export const infernoMap2Coordinates = (worldId: string, baseid: string) => {
  if (!isInfernoMap2BaseId(baseid)) return null;
  const x = Number(baseid.slice(-6, -3));
  const y = Number(baseid.slice(-3));
  if (x >= MapRoom2.WIDTH || y >= MapRoom2.HEIGHT || generateBaseId(worldId, x, y, 2) !== baseid) return null;
  return { x, y };
};

/** Select a regular Moloch layout deterministically for each site. */
export const infernoMap2TribeTemplate = (baseid: string) => {
  const index = Number(baseid) % templates.length;
  return templates[index];
};
