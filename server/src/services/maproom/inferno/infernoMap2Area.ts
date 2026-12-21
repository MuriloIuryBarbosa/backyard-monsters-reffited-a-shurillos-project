import { INFERNO_MAP2_VIEW_RADIUS } from "../../../config/InfernoMapConfig.js";
import { World } from "../../../database/models/world.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import type { Save } from "../../../database/models/save.model.js";
import { BaseType } from "../../../enums/Base.js";
import { MapRoom2, MapRoomCell, MapRoomVersion, WorldLayer } from "../../../enums/MapRoom.js";
import { permissionErr } from "../../../errors/errors.js";
import type { PostgresEM } from "../../../types/PostgresEM.js";
import { generateNoise, getTerrainHeight } from "../v2/generateMap.js";
import { getInfernoMapProgress } from "./infernoMapProgress.js";
import { describeInfernoMap2Cell } from "./infernoMap2Cells.js";

const wrap = (value: number, size: number) => (value + size) % size;

export const infernoMap2Viewport = (x: number, y: number) => {
  const radius = INFERNO_MAP2_VIEW_RADIUS;
  const size = radius * 2 + 1;
  const xs = Array.from({ length: size }, (_, index) => wrap(x - radius + index, MapRoom2.WIDTH));
  const ys = Array.from({ length: size }, (_, index) => wrap(y - radius + index, MapRoom2.HEIGHT));
  return { xs, ys };
};

export const requireInfernoMap2World = async (em: PostgresEM, save: Save) => {
  if (save.type !== BaseType.INFERNO || save.mapversion !== MapRoomVersion.V2 || !save.worldid ||
      !getInfernoMapProgress(save).canEnterMap2) throw permissionErr();
  const world = await em.findOne(World, { uuid: save.worldid, layer: WorldLayer.INFERNO, map_version: MapRoomVersion.V2 });
  if (!world) throw permissionErr();
  const home = await em.findOne(WorldMapCell, { world: world.uuid, uid: save.userid, baseid: save.baseid,
    base_type: MapRoomCell.HOMECELL, map_version: MapRoomVersion.V2 });
  if (!home) throw permissionErr();
  return { world, home };
};

/** Reads an underground viewport and its real player yards using only the owner's assigned world. */
export const getInfernoMap2Area = async (em: PostgresEM, save: Save, center?: { x: number; y: number }) => {
  const { world, home } = await requireInfernoMap2World(em, save);
  const position = center ?? { x: home.x, y: home.y };
  const { xs, ys } = infernoMap2Viewport(position.x, position.y);
  const yards = await em.find(WorldMapCell, { world: world.uuid, map_version: MapRoomVersion.V2,
    x: { $in: xs }, y: { $in: ys } },
  { populate: ["save"], fields: ["x", "y", "uid", "baseid", "base_type", "terrainHeight", "save.type", "save.name", "save.level", "save.damage", "save.destroyed"] });
  const byPosition = new Map(yards.map(yard => [`${yard.x},${yard.y}`, yard]));
  const noise = generateNoise(world.uuid);
  const cells = ys.flatMap(y => xs.map(x => {
    const yard = byPosition.get(`${x},${y}`);
    return describeInfernoMap2Cell(world.uuid, x, y, yard?.terrainHeight ?? getTerrainHeight(noise, x, y), save.userid, yard);
  }));
  return {
    ...getInfernoMapProgress(save),
    world: { id: world.uuid, name: world.name, width: MapRoom2.WIDTH, height: MapRoom2.HEIGHT },
    home: { x: home.x, y: home.y }, center: position, radius: INFERNO_MAP2_VIEW_RADIUS, cells,
  };
};
