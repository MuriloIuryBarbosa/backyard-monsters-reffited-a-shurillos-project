import { LockMode } from "@mikro-orm/core";
import { BaseType } from "../../../enums/Base.js";
import { EnumYardType } from "../../../enums/EnumYardType.js";
import { Save } from "../../../database/models/save.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { postgres } from "../../../server.js";
import {
  RESOURCE_CAPACITIES,
  RESOURCE_PRODUCTION_RATES,
  STRONGHOLD_BONUSES,
  STRUCTURE_RANGE,
} from "../../../config/MapRoom3Config.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { cellKey, getGeneratedCells } from "./generateCells.js";
import { getHexNeighborOffsets } from "./getHexNeighborOffsets.js";
import { isMR3Structure } from "./utils/isMR3Structure.js";
import { MapRoomVersion } from "../../../enums/MapRoom.js";
import { overworldResourcesWithCapacity } from "../../base/overworldStorage.js";

interface ResourceTakeover {
  level: number;
  productionRate: number;
  capacity: number;
  range: number;
}

interface StrongholdTakeover {
  level: number;
  monsterBonus: number;
  towerBonus: number;
  range: number;
}

interface FortificationTakeover {
  level: number;
  fortified?: number;
  weakened?: number;
}

export type TakeoverData = ResourceTakeover | StrongholdTakeover | FortificationTakeover;
export type TakeoverResult = Promise<TakeoverData | null>;

/**
 * Processes an MR3 takeover when a tribe/WM base is captured (damage >= 90, over = 1).
 *
 * Transfers cell ownership to the attacking player, updates the Save and WorldMapCell,
 * adds the cell to the user's outposts, and returns the takeover data object for the
 * client's MapRoom3OutpostSecured popup.
 *
 * Only processes V3 cells - returns null for non-MR3 saves to avoid conflicting with
 * the MR2 explicit takeoverCell endpoint.
 *
 * @param {Save} baseSave - The captured tribe base save
 * @param {Save} attacker - The attacking user's home save
 * @returns {Promise<TakeoverData | null>} Takeover data for the response, or null
 */
export const takeoverCellMR3 = async (baseSave: Save, attacker: Save): TakeoverResult => {
  const { baseid, wmid, level } = baseSave;

  if (baseSave.suspended || !isMR3Structure(wmid)) return null;

  const cell = await postgres.em.transactional(async (em) => {
    const { userid, worldid } = attacker;
    if (!worldid || attacker.mapversion !== MapRoomVersion.V3) return null;

    const cell = await em.findOne(WorldMapCell, {
      baseid,
      world: worldid,
      map_version: MapRoomVersion.V3,
      suspended: false,
    }, { lockMode: LockMode.PESSIMISTIC_WRITE });

    const previousOwnerId = baseSave.type === BaseType.OUTPOST ? baseSave.saveuserid : 0;
    if (!cell || cell.uid === userid || cell.uid !== previousOwnerId) return null;

    const ownerIds = [userid, previousOwnerId].filter((id) => id > 0);
    const owners = await em.find(Save, {
      type: BaseType.MAIN,
      userid: { $in: ownerIds },
    }, { orderBy: { userid: "ASC" }, lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });

    const userSave = owners.find((save) => save.userid === userid);
    if (!userSave || userSave.worldid !== worldid || userSave.mapversion !== MapRoomVersion.V3) return null;
    const previousSave = owners.find((save) => save.userid === previousOwnerId);

    const capturesResource = wmid === EnumYardType.RESOURCE;
    const otherResourcePosts = capturesResource ? await em.find(Save, {
      baseid: { $ne: baseid },
      saveuserid: { $in: ownerIds },
      type: BaseType.OUTPOST,
      mapversion: MapRoomVersion.V3,
      worldid,
      wmid: EnumYardType.RESOURCE,
    }, { fields: ["saveuserid", "level"] }) : [];

    const capacityWithoutTarget = (ownerId: number) => otherResourcePosts.reduce((capacity, outpost) =>
      capacity + (outpost.saveuserid === ownerId ? RESOURCE_CAPACITIES[outpost.level] ?? 0 : 0), 0);

    baseSave.saveuserid = userid;
    baseSave.userid = userid;
    baseSave.homebaseid = userSave.homebaseid;
    baseSave.name = userSave.name;
    baseSave.type = BaseType.OUTPOST;
    baseSave.mapversion = MapRoomVersion.V3;
    baseSave.damage = 0;
    baseSave.destroyed = 0;
    baseSave.resources = {};
    baseSave.monsters = {};
    baseSave.attacks = [];
    baseSave.tutorialstage = 205;
    baseSave.createtime = getCurrentDateTime();
    baseSave.takeoverDate = new Date();

    if (previousSave?.worldid === worldid) {
      previousSave.outposts = previousSave.outposts.filter(([, , id]) => id !== baseid);
      if (previousSave.buildingresources) delete previousSave.buildingresources['b' + baseid];
      if (capturesResource) {
        previousSave.resources = overworldResourcesWithCapacity(previousSave, capacityWithoutTarget(previousOwnerId));
      }
    }

    cell.uid = userid;
    cell.base_type = wmid;

    userSave.outposts = [...userSave.outposts.filter(([, , id]) => id !== baseid), [cell.x, cell.y, baseid]];
    if (capturesResource) {
      const capacity = capacityWithoutTarget(userid) + (RESOURCE_CAPACITIES[level] ?? 0);
      userSave.resources = overworldResourcesWithCapacity(userSave, capacity);
    }

    em.persist([baseSave, cell, userSave]);
    await em.flush();
    return cell;
  });

  if (!cell) return null;

  switch (wmid) {
    case EnumYardType.RESOURCE:
      return {
        level,
        productionRate: RESOURCE_PRODUCTION_RATES[level],
        capacity: RESOURCE_CAPACITIES[level],
        range: STRUCTURE_RANGE[EnumYardType.RESOURCE][level],
      };

    case EnumYardType.STRONGHOLD:
      return {
        level,
        monsterBonus: STRONGHOLD_BONUSES[level],
        towerBonus: STRONGHOLD_BONUSES[level],
        range: STRUCTURE_RANGE[EnumYardType.STRONGHOLD][level],
      };

    case EnumYardType.FORTIFICATION: {
      const cells = getGeneratedCells();

      for (const [dx, dy] of getHexNeighborOffsets(cell.y)) {
        const neighbor = cells.get(cellKey(cell.x + dx, cell.y + dy));

        if (!neighbor) continue;

        if (neighbor.type === EnumYardType.RESOURCE || neighbor.type === EnumYardType.STRONGHOLD) {
          return { level, fortified: neighbor.type };
        }
      }

      return { level, weakened: EnumYardType.RESOURCE };
    }

    default:
      return null;
  }
};
