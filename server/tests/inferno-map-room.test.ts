import { expect, test } from "bun:test";
import { syncUnderHallLevel } from "../src/services/base/syncUnderHallLevel.js";
import type { Save } from "../src/database/models/save.model.js";

test("the Inferno Map Room is available at every completed Under Hall level", async () => {
  const catalog = await Bun.file(new URL("../../client/scripts/INFERNOYARDPROPS.as", import.meta.url)).text();
  const mapRoom = catalog.match(/"id"\s*:\s*11\b[\s\S]*?(?="id"\s*:\s*12\b)/)?.[0];
  expect(mapRoom).toBeDefined();
  expect(mapRoom).not.toMatch(/"block"\s*:\s*true/);
  expect(mapRoom).toMatch(/"cls"\s*:\s*INFERNOMAPROOM/);
  expect(mapRoom).toMatch(/"re"\s*:\s*\[\[14,\s*1,\s*1\]\]/);

  const quantity = JSON.parse(mapRoom!.match(/"quantity"\s*:\s*(\[[\d,\s]+\])/)![1]) as number[];
  expect(quantity.slice(0, 7)).toEqual([0, 1, 1, 1, 1, 1, 1]);
  const building = await Bun.file(new URL("../../client/scripts/INFERNOMAPROOM.as", import.meta.url)).text();
  expect(building).toMatch(/class INFERNOMAPROOM extends BFOUNDATION/);
  expect(building).not.toContain("setmapversion");
});

test("a level six Under Hall repairs stale unlock statistics in both yards", () => {
  const mainSave: Pick<Save, "stats"> = { stats: { other: { underhalLevel: 1, wmi_wave: 3 } } };
  const infernoSave: Pick<Save, "stats" | "buildingdata"> = {
    buildingdata: { 1: { id: 1, t: 14, x: 0, y: 0, l: 6 } },
    stats: { other: { underhalLevel: 2, descentLvl: 12 } },
  };

  syncUnderHallLevel(mainSave, infernoSave);
  expect(mainSave.stats?.other).toEqual({ underhalLevel: 6, wmi_wave: 3 });
  expect(infernoSave.stats?.other).toEqual({ underhalLevel: 6, descentLvl: 12 });
});

test("Under Hall construction, legacy level one saves and completed upgrades unlock correctly", () => {
  const mainSave: Pick<Save, "stats"> = { stats: null };
  const infernoSave: Pick<Save, "stats" | "buildingdata"> = {
    buildingdata: { 1: { id: 1, t: 14, x: 0, y: 0, cB: 60 } },
    stats: null,
  };

  syncUnderHallLevel(mainSave, infernoSave);
  expect(mainSave.stats?.other?.underhalLevel).toBe(0);
  expect(infernoSave.stats?.other?.underhalLevel).toBe(0);
  delete infernoSave.buildingdata![1].cB;
  syncUnderHallLevel(mainSave, infernoSave);
  expect(mainSave.stats?.other?.underhalLevel).toBe(1);

  infernoSave.buildingdata![1].l = 5;
  infernoSave.buildingdata![1].cU = 60;
  syncUnderHallLevel(mainSave, infernoSave);
  expect(mainSave.stats?.other?.underhalLevel).toBe(5);

  infernoSave.buildingdata![1].l = 6;
  delete infernoSave.buildingdata![1].cU;
  syncUnderHallLevel(mainSave, infernoSave);
  expect(mainSave.stats?.other?.underhalLevel).toBe(6);
  expect(infernoSave.stats?.other?.underhalLevel).toBe(6);
});
