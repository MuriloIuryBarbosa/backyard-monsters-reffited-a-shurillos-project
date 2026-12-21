import type { Save } from "../../../database/models/save.model.js";
import { BaseType } from "../../../enums/Base.js";
import { MapRoomCell, Terrain } from "../../../enums/MapRoom.js";
import { generateBaseId } from "../../../utils/generateBaseId.js";
import { infernoMap2TribeTemplate } from "./infernoMap2Tribes.js";

type SavedCell = {
  base_type: number;
  baseid: string;
  uid: number;
  save?: Pick<Save, "type" | "name" | "level" | "damage" | "destroyed">;
};

/** Underground tribes use a distinct, stable ID space for later battles and conquest. */
export const describeInfernoMap2Cell = (worldId: string, x: number, y: number, terrainHeight: number, ownerId: number, cell?: SavedCell) => {
  const terrain = { x, y, terrainHeight };
  if (cell?.base_type === MapRoomCell.HOMECELL && cell.save?.type === BaseType.INFERNO) {
    return { ...terrain, kind: "yard", player: {
      baseid: cell.baseid, name: cell.save.name, level: cell.save.level, own: cell.uid === ownerId,
    } };
  }
  if (cell?.base_type === MapRoomCell.OUTPOST && cell.save) {
    return { ...terrain, kind: "outpost", outpost: {
      baseid: cell.baseid, name: cell.save.name, level: cell.save.level, own: cell.uid === ownerId,
    } };
  }
  const tribeBaseid = generateBaseId(worldId, x, y, 2);
  if (terrainHeight > Terrain.WATER3 && (!cell || (cell.base_type === MapRoomCell.WM &&
      cell.baseid === tribeBaseid && (!cell.save || cell.save.type === BaseType.INFERNO_TRIBE)))) {
    const template = infernoMap2TribeTemplate(tribeBaseid);
    return { ...terrain, kind: "tribe", tribe: {
      baseid: tribeBaseid,
      name: "Moloch",
      buildings: Object.keys(template.buildingdata ?? {}).length,
      damage: cell?.save?.damage ?? 0,
      destroyed: cell?.save?.destroyed ?? 0,
    } };
  }
  return { ...terrain, kind: "terrain" };
};
