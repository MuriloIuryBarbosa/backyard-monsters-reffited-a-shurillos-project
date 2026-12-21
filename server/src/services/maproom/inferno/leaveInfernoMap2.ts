import { LockMode } from "@mikro-orm/core";
import { World } from "../../../database/models/world.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import type { Save } from "../../../database/models/save.model.js";
import { BaseType } from "../../../enums/Base.js";
import { MapRoomVersion, WorldLayer } from "../../../enums/MapRoom.js";
import type { PostgresEM } from "../../../types/PostgresEM.js";

/** Returns a recycled underground map room to Map 1 without touching surface territory. */
export const leaveInfernoMap2 = async (em: PostgresEM, save: Save, surfaceWorldId?: string | null) => {
  if (save.type !== BaseType.INFERNO || save.mapversion !== MapRoomVersion.V2) return;
  await em.transactional(async tx => {
    await tx.execute("SELECT pg_advisory_xact_lock(96341, 2)");
    const world = save.worldid ? await tx.findOne(World, { uuid: save.worldid, layer: WorldLayer.INFERNO },
      { lockMode: LockMode.PESSIMISTIC_WRITE }) : null;
    save.cell = null;
    save.worldid = surfaceWorldId ?? null;
    save.homebase = null;
    save.usemap = 0;
    save.mapversion = MapRoomVersion.V1;
    tx.persist(save);
    await tx.flush();
    if (world) {
      const removed = await tx.nativeDelete(WorldMapCell, { world: world.uuid, uid: save.userid, baseid: save.baseid });
      if (removed > 0) world.playerCount = Math.max(0, world.playerCount - 1);
    }
  });
};
