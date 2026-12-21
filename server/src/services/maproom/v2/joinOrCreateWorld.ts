import { LockMode } from "@mikro-orm/core";

import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { User } from "../../../database/models/user.model.js";
import { Save } from "../../../database/models/save.model.js";
import { World } from "../../../database/models/world.model.js";
import { BaseType } from "../../../enums/Base.js";
import { MapRoom2, MapRoomCell, MapRoomVersion, Terrain, WorldLayer } from "../../../enums/MapRoom.js";
import { infernoMapRequirementsErr, mustLeaveAllianceToChangeWorldErr, permissionErr, relocateOutpostErr } from "../../../errors/errors.js";
import { postgres } from "../../../server.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { invalidateWorldsCache } from "../knownWorlds.js";
import { findFreeCell, type MapPosition } from "./findFreeCell.js";
import { leaveWorld } from "./leaveWorld.js";
import type { PostgresEM } from "../../../types/PostgresEM.js";
import { getInfernoMapProgress } from "../inferno/infernoMapProgress.js";

const RECENT_ACTIVITY_SECONDS = 14 * 24 * 60 * 60;

const getWorldNeighbourhoods = async (em: PostgresEM, worlds: World[], userid: number, layer: WorldLayer) => {
  const neighbourhoods = new Map(worlds.map(({ uuid }) => [uuid, {
    recent: [] as MapPosition[],
    established: [] as MapPosition[],
  }]));
  if (worlds.length === 0) return neighbourhoods;

  const relation = layer === WorldLayer.INFERNO ? "infernosave" : "save";
  const players = await em.find(User, {
    userid: { $ne: userid },
    banned: false,
    archived_at: null,
    [relation]: {
      type: layer === WorldLayer.INFERNO ? BaseType.INFERNO : BaseType.MAIN,
      worldid: { $in: [...neighbourhoods.keys()] },
      mapversion: MapRoomVersion.V2,
      cell: {
        map_version: MapRoomVersion.V2,
        base_type: MapRoomCell.HOMECELL,
        terrainHeight: { $gt: Terrain.WATER3 },
        destroyed_at: null,
        x: { $gte: 0, $lt: MapRoom2.WIDTH },
        y: { $gte: 0, $lt: MapRoom2.HEIGHT },
      },
    },
  }, {
    populate: [`${relation}.cell` as const],
    fields: ["userid", `${relation}.worldid` as const, `${relation}.baseid` as const, `${relation}.savetime` as const,
      `${relation}.cell.world` as const, `${relation}.cell.baseid` as const,
      `${relation}.cell.uid` as const, `${relation}.cell.x` as const, `${relation}.cell.y` as const],
    orderBy: { [relation]: { savetime: "DESC" }, userid: "ASC" },
  });

  const cutoff = getCurrentDateTime() - RECENT_ACTIVITY_SECONDS;
  for (const player of players) {
    const yard = player[relation];
    const cell = yard?.cell;
    if (!yard?.worldid || !cell || cell.world.uuid !== yard.worldid || cell.uid !== player.userid || cell.baseid !== yard.baseid)
      continue;

    const neighbourhood = neighbourhoods.get(yard.worldid)!;
    const position = { x: cell.x, y: cell.y };
    neighbourhood.established.push(position);
    if (yard.savetime >= cutoff) neighbourhood.recent.push(position);
  }
  return neighbourhoods;
};

/** Places a Map Room 2 yard near recent players in the most active world with room. */
export const joinOrCreateWorld = async (user: User, save: Save, manager: PostgresEM = postgres.em, relocate = false) => {
  const assigned = await manager.transactional(async (em) => {
    // Serialize world selection and tile assignment, including when no world exists yet.
    await em.execute("SELECT pg_advisory_xact_lock(96341, 2)");
    if (!await em.refresh(save, { lockMode: LockMode.PESSIMISTIC_WRITE })) throw new Error("Yard not found");
    if (save.saveuserid !== user.userid || (save.type !== BaseType.MAIN && save.type !== BaseType.INFERNO)) throw permissionErr();
    const underground = save.type === BaseType.INFERNO;
    const layer = underground ? WorldLayer.INFERNO : WorldLayer.SURFACE;
    if (underground) {
      if (relocate) throw permissionErr();
      if (!getInfernoMapProgress(save).canEnterMap2) throw infernoMapRequirementsErr();
      // Map 1 carries the surface world id for legacy neighbour matching only.
      // A Map 2 assignment is identified by its own world, version and cell.
      if (save.mapversion === MapRoomVersion.V2) {
        const world = save.worldid && await em.findOne(World, { uuid: save.worldid, layer });
        if (!world || !save.cell) throw permissionErr();
        return false;
      }
      if (save.mapversion !== MapRoomVersion.V1) throw permissionErr();
    }
    const previousWorld = underground ? null : save.worldid;
    let previousPosition: MapPosition | undefined;
    if (relocate) {
      if (save.mapversion !== MapRoomVersion.V2 || !previousWorld) return false;
      if (save.outposts.length > 0) throw relocateOutpostErr();
      if (user.alliance_id) throw mustLeaveAllianceToChangeWorldErr();
      await em.populate(save, ["cell"], { fields: ["cell.x", "cell.y"] });
      if (save.cell) previousPosition = { x: save.cell.x, y: save.cell.y };
      await leaveWorld(user, save, em);
    } else if (previousWorld) {
      return false;
    }

    const availableWorlds = await em.find(World, {
      playerCount: { $lt: MapRoom2.MAX_PLAYERS },
      map_version: MapRoomVersion.V2,
      layer,
    }, { refresh: true, orderBy: { createdAt: "ASC", uuid: "ASC" } });
    const neighbourhoods = await getWorldNeighbourhoods(em, availableWorlds, user.userid, layer);
    availableWorlds.sort((a, b) => neighbourhoods.get(b.uuid)!.recent.length - neighbourhoods.get(a.uuid)!.recent.length ||
      b.playerCount - a.playerCount);

    let world: World | undefined;
    let position: ReturnType<typeof findFreeCell> = null;
    for (const candidate of availableWorlds) {
      const locked = await em.findOne(World, {
        uuid: candidate.uuid,
        layer,
        playerCount: { $lt: MapRoom2.MAX_PLAYERS },
      }, { refresh: true, lockMode: LockMode.PESSIMISTIC_WRITE });
      if (!locked) continue;

      const cells = await em.find(WorldMapCell, {
        world: locked.uuid,
        map_version: MapRoomVersion.V2,
        x: { $gte: 0, $lt: MapRoom2.WIDTH },
        y: { $gte: 0, $lt: MapRoom2.HEIGHT },
      }, {
        fields: ["x", "y"],
      });
      const occupied: MapPosition[] = cells;
      if (locked.uuid === previousWorld && previousPosition) occupied.push(previousPosition);
      const { recent, established } = neighbourhoods.get(locked.uuid)!;
      position = findFreeCell(locked.uuid, occupied, recent.length > 0 ? recent : established);
      if (position) {
        world = locked;
        break;
      }
    }

    if (!world) {
      world = em.create(World, { name: underground ? "Inferno" : "New World", map_version: MapRoomVersion.V2, layer });
      position = findFreeCell(world.uuid, [], []);
    }
    if (!position) throw new Error("Map Room 2 has no free land tile");

    const { x, y, terrainHeight } = position;
    const homeCell = new WorldMapCell(world, x, y, terrainHeight);
    homeCell.uid = user.userid;
    homeCell.base_type = MapRoomCell.HOMECELL;
    homeCell.baseid = save.baseid;
    homeCell.map_version = MapRoomVersion.V2;

    world.playerCount += 1;
    save.mapversion = MapRoomVersion.V2;
    save.mr2upgraded = true;
    save.usemap = underground ? 0 : 1;
    save.cell = homeCell;
    save.worldid = world.uuid;
    save.homebase = [x.toString(), y.toString()];

    em.persist([world, homeCell, save]);
    return true;
  });

  if (assigned) await invalidateWorldsCache();
};
