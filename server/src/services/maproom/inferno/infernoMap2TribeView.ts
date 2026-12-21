import { devConfig } from "../../../config/GameConfig.js";
import { Save } from "../../../database/models/save.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import type { User } from "../../../database/models/user.model.js";
import { MapRoomVersion } from "../../../enums/MapRoom.js";
import { permissionErr } from "../../../errors/errors.js";
import type { PostgresEM } from "../../../types/PostgresEM.js";
import { generateNoise, getTerrainHeight } from "../v2/generateMap.js";
import { requireInfernoMap2World } from "./infernoMap2Area.js";
import { describeInfernoMap2Cell } from "./infernoMap2Cells.js";
import { infernoMap2Coordinates, infernoMap2TribeTemplate } from "./infernoMap2Tribes.js";

/** Resolve the same site advertised in the map, without reserving cells merely by viewing them. */
export const viewInfernoMap2Tribe = async (em: PostgresEM, user: User, baseid: string): Promise<Save> => {
  await em.populate(user, ["infernosave"]);
  const save = user.infernosave;
  if (!devConfig.infernoMaproom || !save || save.saveuserid !== user.userid) throw permissionErr();
  const { world } = await requireInfernoMap2World(em, save);
  const position = infernoMap2Coordinates(world.uuid, baseid);
  if (!position) throw permissionErr();

  const { x, y } = position;
  const cell = await em.findOne(WorldMapCell, { world: world.uuid, map_version: MapRoomVersion.V2, x, y },
    { populate: ["save"] });
  const terrain = cell?.terrainHeight ?? getTerrainHeight(generateNoise(world.uuid), x, y);
  if (describeInfernoMap2Cell(world.uuid, x, y, terrain, user.userid, cell ?? undefined).kind !== "tribe") throw permissionErr();
  if (cell?.save) return cell.save;

  return Object.assign(new Save(), structuredClone(infernoMap2TribeTemplate(baseid)), {
    baseid, worldid: world.uuid, mapversion: MapRoomVersion.V2, name: "Moloch",
  });
};
