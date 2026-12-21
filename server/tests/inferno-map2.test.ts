import { expect, test } from "bun:test";
import { BaseType } from "../src/enums/Base.js";
import { MapRoomCell, MapRoomVersion, Terrain } from "../src/enums/MapRoom.js";
import { describeInfernoMap2Cell } from "../src/services/maproom/inferno/infernoMap2Cells.js";
import { getInfernoMapProgress } from "../src/services/maproom/inferno/infernoMapProgress.js";
import { infernoMap2Viewport } from "../src/services/maproom/inferno/infernoMap2Area.js";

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
