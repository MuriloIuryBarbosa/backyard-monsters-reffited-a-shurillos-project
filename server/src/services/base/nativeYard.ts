import { LockMode } from "@mikro-orm/core";
import z from "zod";
import { RESOURCE_CAPACITIES } from "../../config/MapRoom3Config.js";
import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { postgres } from "../../server.js";
import type { BuildingData, BuildingDataMap } from "../../types/BuildingData.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { isAttackActive } from "./isAttackActive.js";
import { collectibleAmount, collectorResource, layoutRevision, positionOf, swapGroup, swapPositions } from "./nativeYardRules.js";
import { ownedResourceOutposts, overworldResourcesWithCapacity } from "./overworldStorage.js";
import { RESOURCE_KEYS } from "./updateResources.js";

const buildingKey = z.string().regex(/^\d{1,12}$/);
const revision = z.string().regex(/^[a-f0-9]{64}$/);
export const yardAction = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("swap"), revision, building: buildingKey, target: buildingKey }),
  z.strictObject({ action: z.literal("collect"), revision, building: buildingKey }),
]);

const mainYard = (userid: number) => ({ type: BaseType.MAIN, userid, saveuserid: userid });

const fail = (status: Status, message: string): never => {
  throw new ClientSafeError({ status, message, data: {} });
};

const starterBuildings = (): BuildingDataMap => ({
  "0": { id: 0, t: 14, x: -70, y: 0, X: -70, Y: 0, l: 1 },
  "1": { id: 1, t: 1, x: 60, y: 0, X: 60, Y: 0, l: 1, st: 200 },
  "2": { id: 2, t: 2, x: 60, y: 70, X: 60, Y: 70, l: 1 },
  "3": { id: 3, t: 12, x: 60, y: -70, X: 60, Y: -70, l: 1 },
});

const underWork = (building: BuildingData) =>
  Boolean(building.cB || building.cU || building.cF || building.cR || building.rE);

const damaged = (save: Save, building: BuildingData) =>
  building.hp != null || Object.hasOwn(save.buildinghealthdata ?? {}, String(building.id));

const available = (save: Save, building: BuildingData) => !underWork(building) && !damaged(save, building);

async function yardResources(save: Save) {
  if (save.mapversion === MapRoomVersion.V3) {
    const posts = await ownedResourceOutposts(save);
    const capacity = posts.reduce((total, post) => total + (RESOURCE_CAPACITIES[post.level] ?? 0), 0);
    return overworldResourcesWithCapacity(save, capacity);
  }
  if (save.mapversion === MapRoomVersion.V2) return overworldResourcesWithCapacity(save);
  return save.resources ?? {};
}

function yardView(save: Save, resources: NonNullable<Save["resources"]>) {
  const buildings = save.buildingdata ?? {};
  const locked = isAttackActive(save);
  return {
    revision: layoutRevision(buildings),
    level: save.level,
    mapVersion: save.mapversion,
    locked,
    resources: RESOURCE_KEYS.map((key) => ({ key, amount: resources[key] ?? 0, capacity: resources[`${key}max`] ?? 0 })),
    buildings: Object.entries(buildings).flatMap(([id, building]) => {
      if (!building || !Number.isInteger(building.t)) return [];
      const position = positionOf(building);
      if (!position) return [];
      const key = collectorResource(building.t);
      const editable = !locked && available(save, building);
      return [{
        id, ...position, type: building.t, level: building.l || 1,
        damaged: damaged(save, building), underWork: underWork(building),
        group: editable ? swapGroup(building.t) : -1,
        collectible: editable && key ? collectibleAmount(building, resources[key], resources[`${key}max`]) : 0,
      }];
    }),
  };
}

export async function readNativeYard(user: User, initialize = false) {
  let save = await postgres.em.findOne(Save, mainYard(user.userid));
  if (initialize) {
    if (!save) save = await Save.createMainSave(postgres.em, user);
    const yard = save;
    if (!yard.savetime && !yard.tutorialstage && !Object.keys(yard.buildingdata ?? {}).length) {
      save = await postgres.em.transactional(async (em) => {
        const current = await em.findOneOrFail(Save, mainYard(user.userid), { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
        if (!current.savetime && !current.tutorialstage && !Object.keys(current.buildingdata ?? {}).length) {
          current.buildingdata = starterBuildings();
          current.resources = {
            ...current.resources,
            r1: Math.max(current.resources?.r1 ?? 0, 1600),
            r2: Math.max(current.resources?.r2 ?? 0, 1600),
          };
          current.savetime = getCurrentDateTime();
          await em.flush();
        }
        return current;
      });
    }
  }
  if (!save) return fail(Status.NOT_FOUND, "Abra seu quintal para começar.");
  return yardView(save, await yardResources(save));
}

export async function updateNativeYard(user: User, input: z.infer<typeof yardAction>) {
  return postgres.em.transactional(async (em) => {
    const save = await em.findOne(Save, mainYard(user.userid), { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
    if (!save) return fail(Status.NOT_FOUND, "Abra seu quintal para começar.");
    if (isAttackActive(save)) return fail(Status.CONFLICT, "Seu quintal está sob ataque.");
    const buildings = save.buildingdata ?? {};
    if (layoutRevision(buildings) !== input.revision) return fail(Status.CONFLICT, "O quintal mudou. Confira a posição e tente novamente.");
    const building = buildings[input.building];
    if (!building || !available(save, building)) return fail(Status.CONFLICT, "A construção está indisponível.");

    const resources = await yardResources(save);
    if (input.action === "swap") {
      const target = buildings[input.target];
      const swapped = target && available(save, target) && swapPositions(buildings, input.building, input.target);
      if (!swapped) return fail(Status.BAD_REQUEST, "Escolha outra construção disponível com a mesma área.");
      save.buildingdata = swapped;
    } else {
      const key = collectorResource(building.t);
      if (!key) return fail(Status.BAD_REQUEST, "Escolha um coletor de recursos.");
      const amount = collectibleAmount(building, resources[key], resources[`${key}max`]);
      if (!amount) return fail(Status.CONFLICT, "O coletor está vazio ou o armazenamento está cheio.");
      resources[key] += amount;
      save.resources = resources;
      save.buildingdata = { ...buildings, [input.building]: { ...building, st: Number(building.st) - amount } };
    }
    // Leave savetime intact. Legacy production and countdowns still replay from that timestamp.
    await em.flush();
    return yardView(save, resources);
  });
}
