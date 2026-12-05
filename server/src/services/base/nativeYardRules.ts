import { createHash } from "node:crypto";
import type { BuildingData, BuildingDataMap } from "../../types/BuildingData.js";

const resources = ["r1", "r2", "r3", "r4"] as const;

// Buildings with the same square footprint can trade places without changing occupied terrain.
const swappable = [
  [1, 2, 3, 4, 12, 20, 21, 23, 25, 115, 118],
  [5, 11, 22, 51],
  [6, 9, 19, 113],
  [8, 10, 26, 116, 119],
  [15, 128],
  [17, 18],
];

export const swapGroup = (type: number) => swappable.findIndex((group) => group.includes(type));

export function positionOf(building: BuildingData) {
  if (!building) return;
  const x = building.X ?? building.x;
  const y = building.Y ?? building.y;
  // GRID.as uses a 2600 × 2600 world centered at the origin.
  if (typeof x === "number" && typeof y === "number" && Math.abs(x) <= 1300 && Math.abs(y) <= 1300) {
    return { x, y };
  }
}

const placedAt = (building: BuildingData, { x, y }: { x: number; y: number }): BuildingData => {
  // Flash reads uppercase coordinates. Retain the lowercase fields on records that already use them.
  const moved = { ...building, X: x, Y: y };
  if ("x" in building) moved.x = x;
  if ("y" in building) moved.y = y;
  return moved;
};

export function swapPositions(buildings: BuildingDataMap, first: string, second: string) {
  if (first === second || !Object.hasOwn(buildings, first) || !Object.hasOwn(buildings, second)) return;
  const a = buildings[first];
  const b = buildings[second];
  if (!a || !b) return;
  const group = swapGroup(a.t);
  if (group < 0 || swapGroup(b.t) !== group) return;
  const from = positionOf(a);
  const to = positionOf(b);
  if (!from || !to || (from.x === to.x && from.y === to.y)) return;
  return { ...buildings, [first]: placedAt(a, to), [second]: placedAt(b, from) };
}

export const collectorResource = (type: number) => resources[type - 1];

export function collectibleAmount(building: BuildingData, balance: unknown, limit: unknown) {
  const values = [building.st, balance, limit];
  if (!values.every((value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0)) return 0;
  return Math.max(0, Math.min(Number(building.st), Number(limit) - Number(balance)));
}

export function layoutRevision(buildings: BuildingDataMap) {
  const canonical = JSON.stringify(buildings, (_, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    // PostgreSQL JSONB can return object keys in a different order from the update response.
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]));
  });
  return createHash("sha256").update(canonical).digest("hex");
}
