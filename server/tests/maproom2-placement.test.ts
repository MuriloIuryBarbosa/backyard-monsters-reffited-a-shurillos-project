import { expect, test } from "bun:test";

import { MapRoom2, Terrain } from "../src/enums/MapRoom.js";
import { findFreeCell } from "../src/services/maproom/v2/findFreeCell.js";
import { generateNoise, getTerrainHeight } from "../src/services/maproom/v2/generateMap.js";

const seed = "maproom2-placement";
const noise = generateNoise(seed);

test("Map Room 2 places a yard on free land next to an active yard", () => {
  const home = { x: 400, y: 400 };
  const result = findFreeCell(seed, [home], [home]);
  const adjacent = [[400, 399], [400, 401], [399, 400], [399, 399], [401, 400], [401, 399]];

  expect(result?.terrainHeight).toBeGreaterThan(Terrain.WATER3);
  expect(adjacent).toContainEqual([result?.x, result?.y]);
});

test("Map Room 2 can place a nearby yard across the wrapping map edge", () => {
  const farEdge = MapRoom2.WIDTH - 1;
  const y = Array.from({ length: 20 }, (_, i) => 390 + i)
    .find((row) => getTerrainHeight(noise, farEdge, row) > Terrain.WATER3)!;
  const home = { x: 0, y };
  const occupied = [home, { x: 0, y: y - 1 }, { x: 0, y: y + 1 }, { x: farEdge, y: y - 1 },
    { x: 1, y }, { x: 1, y: y - 1 }];

  expect(findFreeCell(seed, occupied, [home])).toMatchObject({ x: farEdge, y });
});

test("Map Room 2 leaves the origin reserved even when it is the nearest land", () => {
  const home = { x: 0, y: 1 };
  const result = findFreeCell(seed, [home, { x: 0, y: 2 }], [home]);

  expect(result?.terrainHeight).toBeGreaterThan(Terrain.WATER3);
  expect([result?.x, result?.y]).not.toEqual([0, 0]);
  expect([result?.x, result?.y]).not.toEqual([0, 2]);
});
