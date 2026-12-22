import { Save } from "../../database/models/save.model.js";
import { OUTPOST_RESOURCE_CAPACITY } from "../../config/MapRoom2Config.js";
import { BaseType } from "../../enums/Base.js";
import { EnumYardType } from "../../enums/EnumYardType.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { postgres } from "../../server.js";
import { RESOURCE_KEYS } from "./updateResources.js";

type StorageSave = Pick<Save, "buildingdata" | "storedata" | "resources" | "mapversion" | "outposts">;

// Match BUILDING6 in YARD_PROPS.as and the packing order in BASE.CalcResources.
const SILO_CAPACITY = [7500, 15000, 30000, 60000, 120000, 240000, 480000, 960000, 1920000, 3840000];

export const ownedResourceOutposts = (save: Save) => postgres.em.find(Save, {
  saveuserid: save.userid,
  type: BaseType.OUTPOST,
  wmid: EnumYardType.RESOURCE,
  mapversion: MapRoomVersion.V3,
  worldid: save.worldid,
  suspended: false,
}, { fields: ["level"] });

/** Returns the main yard resource pool with limits calculated from its current territory. */
export const overworldResourcesWithCapacity = (save: StorageSave, resourceOutpostCapacity = 0) => {
  let yardCapacity = 10_000;
  for (const building of Object.values(save.buildingdata ?? {})) {
    if (Number(building?.t) === 6) yardCapacity += SILO_CAPACITY[Number(building.l ?? 1) - 1] ?? 0;
  }

  const packing = Math.trunc((1 + 0.1 * Number(save.storedata?.BIP?.q ?? 0)) * 100) / 100;
  const mr3Capacity = save.mapversion === MapRoomVersion.V3 ? resourceOutpostCapacity : 0;
  const mr2Capacity = save.mapversion === MapRoomVersion.V2 ? save.outposts.length * OUTPOST_RESOURCE_CAPACITY : 0;
  const capacity = Math.floor((yardCapacity + mr3Capacity) * packing) + mr2Capacity;

  const resources = { ...save.resources };
  for (const key of RESOURCE_KEYS) resources[`${key}max`] = capacity;
  return resources;
};
