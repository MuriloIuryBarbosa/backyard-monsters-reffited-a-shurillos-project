import { expect, mock, test } from "bun:test";
import { Save } from "../src/database/models/save.model.js";
import { User } from "../src/database/models/user.model.js";
import { BaseType } from "../src/enums/Base.js";

const saves = new Map<number, Save>();
const findOne = async (_entity: typeof Save, filter: { basesaveid: number; userid: number; saveuserid: number; type: string }) => {
  const save = saves.get(filter.basesaveid);
  return save?.userid === filter.userid && save.saveuserid === filter.saveuserid && save.type === filter.type ? save : null;
};
mock.module("../src/server.js", () => ({
  postgres: { em: { findOne, transactional: async (action: (em: { findOne: typeof findOne }) => Promise<unknown>) => action({ findOne }) } },
}));

const { getYardTemplates, saveYardTemplate, plannerTemplateInput, plannerYard } = await import("../src/services/yardplanner/templates.js");
const surfaceData = { 0: { x: 10, y: 20, id: 1, type: 14 } };
const infernoData = { 0: { x: -25, y: 35, id: 1, type: 14 } };

test("the surface and inferno can save the same slot independently, including legacy string slot IDs", async () => {
  const surface = Object.assign(new Save(), { basesaveid: 10, userid: 1, saveuserid: 1, type: BaseType.MAIN,
    savetemplate: [{ slotid: "0", name: "Superfície", data: JSON.stringify(surfaceData) }] });
  const inferno = Object.assign(new Save(), { basesaveid: 11, userid: 1, saveuserid: 1, type: BaseType.INFERNO });
  saves.set(10, surface);
  saves.set(11, inferno);
  const player = Object.assign(new User(), { userid: 1, save: surface, infernosave: inferno });

  expect(await getYardTemplates(player, plannerYard.parse(undefined))).toEqual([
    { slotid: 0, name: "Superfície", data: JSON.stringify(surfaceData) },
  ]);
  await saveYardTemplate(player, plannerTemplateInput.parse({ yard: "inferno", slotid: 0, name: "Inferno", data: infernoData }));
  expect(await getYardTemplates(player, BaseType.INFERNO)).toEqual([
    { slotid: 0, name: "Inferno", data: JSON.stringify(infernoData) },
  ]);
  expect(surface.savetemplate[0].name).toBe("Superfície");
  await saveYardTemplate(player, plannerTemplateInput.parse({ slotid: "0", name: "Novo", data: surfaceData }));
  expect(surface.savetemplate).toHaveLength(1);
  expect(surface.savetemplate[0].name).toBe("Novo");
  expect(inferno.savetemplate[0].name).toBe("Inferno");
});

test("template requests cannot select other yards or bypass account ownership", async () => {
  expect(plannerYard.safeParse("outpost").success).toBe(false);
  expect(plannerTemplateInput.safeParse({ slotid: 10, name: "Layout", data: surfaceData }).success).toBe(false);
  expect(plannerTemplateInput.safeParse({ slotid: 0, name: "Layout", data: "invalid" }).success).toBe(false);
  const other = Object.assign(new Save(), { basesaveid: 12, userid: 2, saveuserid: 2, type: BaseType.INFERNO });
  saves.set(12, other);
  const player = Object.assign(new User(), { userid: 1, infernosave: other });
  await expect(getYardTemplates(player, BaseType.INFERNO)).rejects.toThrow();
  player.infernosave = null;
  await expect(saveYardTemplate(player, plannerTemplateInput.parse({ yard: "inferno", slotid: 0, name: "Layout", data: infernoData }))).rejects.toThrow();
});
