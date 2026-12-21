import { INFERNO_MAP2_MIN_UNDERHALL, INFERNO_MAP2_ROOM_LEVEL, INFERNO_MAP_ROOM_TYPE } from "../../../config/InfernoMapConfig.js";
import { MapRoomVersion } from "../../../enums/MapRoom.js";
import type { BuildingDataMap } from "../../../types/BuildingData.js";
import type { Save } from "../../../database/models/save.model.js";

/** Level 1 is omitted from ordinary client saves. Buildings under construction have no completed level. */
function completedLevel(buildings: BuildingDataMap, type: number): number {
  const building = Object.values(buildings).find(item => item && item.t === type);
  if (!building || Number(building.cB ?? 0) > 0) return 0;
  const level = Number(building.l ?? 1);
  return Number.isInteger(level) && level >= 1 ? level : 0;
}

export const getInfernoMapProgress = (save: Pick<Save, "buildingdata" | "mapversion" | "mr2upgraded">) => {
  const buildings = save.buildingdata ?? {};
  const underhallLevel = completedLevel(buildings, 14);
  const roomLevel = completedLevel(buildings, INFERNO_MAP_ROOM_TYPE);
  const canEnterMap2 = underhallLevel >= INFERNO_MAP2_MIN_UNDERHALL && roomLevel >= INFERNO_MAP2_ROOM_LEVEL;
  return {
    mapVersion: save.mapversion === MapRoomVersion.V2 ? MapRoomVersion.V2 : MapRoomVersion.V1,
    underhallLevel,
    roomLevel,
    canEnterMap2,
    previouslyUpgraded: Boolean(save.mr2upgraded),
  };
};
