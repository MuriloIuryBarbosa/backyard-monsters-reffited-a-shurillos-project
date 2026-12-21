import { expect, test } from "bun:test";
import { BaseType } from "../src/enums/Base.js";
import { MapRoomCell, MapRoomVersion, Terrain, WorldLayer } from "../src/enums/MapRoom.js";
import { describeInfernoMap2Cell } from "../src/services/maproom/inferno/infernoMap2Cells.js";
import { getInfernoMapProgress } from "../src/services/maproom/inferno/infernoMapProgress.js";
import { infernoMap2Viewport } from "../src/services/maproom/inferno/infernoMap2Area.js";
import { infernoMap2Coordinates, infernoMap2TribeTemplate } from "../src/services/maproom/inferno/infernoMap2Tribes.js";
import { viewInfernoMap2Tribe } from "../src/services/maproom/inferno/infernoMap2TribeView.js";
import { World } from "../src/database/models/world.model.js";
import type { User } from "../src/database/models/user.model.js";
import type { PostgresEM } from "../src/types/PostgresEM.js";
import { generateBaseId } from "../src/utils/generateBaseId.js";
import { generateNoise, getTerrainHeight } from "../src/services/maproom/v2/generateMap.js";

test("the underground map requires the completed underhall and map room upgrades", () => {
  const save = { mapversion: MapRoomVersion.V1, mr2upgraded: false,
    buildingdata: { "1": { id: 1, t: 14, l: 6, x: 0, y: 0 }, "2": { id: 2, t: 11, l: 1, x: 0, y: 0, cU: 1 } } };
  expect(getInfernoMapProgress(save).canEnterMap2).toBe(false);
  save.buildingdata["2"].l = 2;
  save.buildingdata["2"].cU = 0;
  expect(getInfernoMapProgress(save).canEnterMap2).toBe(true);
  save.buildingdata["1"].l = 5;
  expect(getInfernoMapProgress(save).canEnterMap2).toBe(false);
});

test("Map 2 site identifiers are scoped to their underground world and map boundaries", () => {
  const id = generateBaseId("inferno-world", 22, 33, 2);
  expect(infernoMap2Coordinates("inferno-world", id)).toEqual({ x: 22, y: 33 });
  expect(infernoMap2Coordinates("other-world", id)).toBeNull();
  expect(infernoMap2Coordinates("inferno-world", generateBaseId("inferno-world", 800, 0, 2))).toBeNull();
  expect(infernoMap2Coordinates("inferno-world", generateBaseId("inferno-world", 22, 33))).toBeNull();
  expect(infernoMap2Coordinates("inferno-world", "214")).toBeNull();
  expect(Number(infernoMap2TribeTemplate(id).baseid)).toBeGreaterThanOrEqual(214);
});

test("tribe previews share the map layout and reject water, occupied sites and other worlds", async () => {
  const world = { uuid: "inferno-preview-world", layer: WorldLayer.INFERNO };
  const user = { userid: 1, infernosave: { userid: 1, saveuserid: 1, baseid: "123", worldid: world.uuid,
    type: BaseType.INFERNO, mapversion: MapRoomVersion.V2, mr2upgraded: true,
    buildingdata: { "1": { t: 14, l: 6 }, "2": { t: 11, l: 2 } } } } as unknown as User;
  const noise = generateNoise(world.uuid);
  const points = Array.from({ length: 100 }, (_, index) => ({ x: 100 + index * 5, y: 211 }));
  const land = points.find(({ x, y }) => getTerrainHeight(noise, x, y) > Terrain.WATER3)!;
  const water = points.find(({ x, y }) => getTerrainHeight(noise, x, y) <= Terrain.WATER3)!;
  const baseid = generateBaseId(world.uuid, land.x, land.y, 2);
  let occupied = false;
  let hasHome = true;
  const em = {
    populate: async () => user,
    findOne: async (entity: unknown, where: Record<string, unknown>) => {
      if (entity === World) return where.layer === world.layer ? world : null;
      if (where.base_type === MapRoomCell.HOMECELL) return hasHome ? { x: 1, y: 1 } : null;
      return occupied ? { base_type: MapRoomCell.OUTPOST, terrainHeight: Terrain.LAND1, baseid, uid: 2 } : null;
    },
  } as unknown as PostgresEM;
  const preview = await viewInfernoMap2Tribe(em, user, baseid);
  const description = describeInfernoMap2Cell(world.uuid, land.x, land.y, Terrain.LAND1, 1);
  expect(preview).toMatchObject({ type: BaseType.INFERNO_TRIBE, baseid, worldid: world.uuid, mapversion: MapRoomVersion.V2 });
  expect(description.tribe?.buildings).toBe(Object.keys(preview.buildingdata).length);
  expect(preview.buildingdata).toEqual(infernoMap2TribeTemplate(baseid).buildingdata!);
  expect(preview.buildingdata).not.toBe(infernoMap2TribeTemplate(baseid).buildingdata!);
  await expect(viewInfernoMap2Tribe(em, user, generateBaseId("other-world", land.x, land.y, 2))).rejects.toThrow();
  await expect(viewInfernoMap2Tribe(em, user, generateBaseId(world.uuid, water.x, water.y, 2))).rejects.toThrow();
  occupied = true;
  await expect(viewInfernoMap2Tribe(em, user, baseid)).rejects.toThrow();
  occupied = false;
  hasHome = false;
  await expect(viewInfernoMap2Tribe(em, user, baseid)).rejects.toThrow();
});

test("the underground viewport wraps at the world boundary", () => {
  const { xs, ys } = infernoMap2Viewport(0, 799);
  expect(xs).toEqual([795, 796, 797, 798, 799, 0, 1, 2, 3, 4, 5]);
  expect(ys).toEqual([794, 795, 796, 797, 798, 799, 0, 1, 2, 3, 4]);
});

test("underground land exposes stable tribe sites and respects occupied yard and outpost cells", () => {
  const world = "underground-test";
  const site = describeInfernoMap2Cell(world, 10, 11, Terrain.LAND1, 1);
  expect(site).toMatchObject({ kind: "tribe", tribe: { name: "Moloch", damage: 0 } });
  expect(describeInfernoMap2Cell(world, 10, 11, Terrain.LAND1, 2)).toEqual(site);
  expect(describeInfernoMap2Cell(world, 10, 11, Terrain.WATER1, 1)).toMatchObject({ kind: "terrain" });
  const yard = { base_type: MapRoomCell.HOMECELL, baseid: "123", uid: 1,
    save: { type: BaseType.INFERNO, name: "Inferno", level: 8, damage: 0, destroyed: 0 } };
  expect(describeInfernoMap2Cell(world, 10, 11, Terrain.LAND1, 1, yard)).toMatchObject({ kind: "yard", player: { own: true } });
  expect(describeInfernoMap2Cell(world, 10, 11, Terrain.LAND1, 2, { ...yard, base_type: MapRoomCell.OUTPOST })).toMatchObject({ kind: "outpost", outpost: { own: false } });
});
