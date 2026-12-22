import { LockMode } from "@mikro-orm/core";
import type { KoaController } from "../../../utils/KoaController.js";
import { Save } from "../../../database/models/save.model.js";
import { User } from "../../../database/models/user.model.js";
import { postgres } from "../../../server.js";
import { invalidateWorldsCache } from "../../../services/maproom/knownWorlds.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { Status } from "../../../enums/StatusCodes.js";
import { BaseType } from "../../../enums/Base.js";
import { MapRoomCell, MapRoomVersion } from "../../../enums/MapRoom.js";
import {
  Operation,
  RESOURCE_KEYS,
  updateResources,
} from "../../../services/base/updateResources.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { validateRange } from "../../../services/maproom/v2/validateRange.js";
import { TakeoverCellSchema } from "../../../schemas/TakeoverCellSchema.js";
import { notEnoughShinyErr, takeoverCellErr, shinyLockedErr } from "../../../errors/errors.js";
import { isShinyLocked } from "../../../services/user/shinyLock.js";
import { scoreOutpostTakeover } from "../../../services/events/monsterMadness/scoreOutpostTakeover.js";
import { overworldResourcesWithCapacity } from "../../../services/base/overworldStorage.js";

/**
 * Controller to handle the takeover of a cell on the world map via shiny or resources.
 *
 * Retrieve the cell that is being taken over, by querying it with the baseid from the client.
 * To transfer ownership, update properties on the user, user's save, the cell and the associated cell save.
 * The previous owner's outposts are updated to reflect the takeover.
 * While Monster Madness is running, a Map Room 2 Outpost also scores for the player.
 *
 * @param {Context} ctx - The Koa context object.
 * @throws Will throw an error if the base or base type is invalid.
 */
export const takeoverCell: KoaController = async (ctx) => {
  const { baseid, resources, shiny } = TakeoverCellSchema.parse(ctx.request.body);
  const currentUser: User = ctx.authUser;
  const isOriginCell = await postgres.em.transactional(async (em) => {
    await em.populate(currentUser, ["save"]);

    const worldid = currentUser.save?.worldid;
    if (!worldid) throw takeoverCellErr();

    const cell = await em.findOne(WorldMapCell, {
      baseid,
      world: worldid,
      map_version: MapRoomVersion.V2,
      suspended: false,
    }, { lockMode: LockMode.PESSIMISTIC_WRITE });

    if (!cell) throw takeoverCellErr();
    await em.populate(cell, ["save", "world"]);

    const cellSave = cell.save;
    if (!cellSave || cellSave.type === BaseType.MAIN) throw takeoverCellErr();
    if (cell.uid === currentUser.userid) return false;
    if (cellSave.damage < 90) throw takeoverCellErr();

    const ownerIds = [currentUser.userid, cell.uid].filter((id) => id > 0);
    const owners = await em.find(Save, {
      type: BaseType.MAIN,
      userid: { $in: ownerIds },
    }, { orderBy: { userid: "ASC" }, lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
    const userSave = owners.find((save) => save.userid === currentUser.userid);
    if (!userSave || userSave.mapversion !== MapRoomVersion.V2 || userSave.worldid !== worldid) throw takeoverCellErr();

    await validateRange(currentUser, userSave, MapRoomVersion.V2, { attackCell: cell });

    if (shiny) {
      if (isShinyLocked(currentUser)) throw shinyLockedErr();
      if (userSave.credits < shiny) throw notEnoughShinyErr();
      userSave.credits -= shiny;
    } else if (resources) {
      const held = userSave.resources ?? {};
      if (RESOURCE_KEYS.some((key) => Number(held[key] ?? 0) < resources[key])) throw takeoverCellErr();
      userSave.resources = updateResources(resources, held, Operation.SUBTRACT);
    }

    await scoreOutpostTakeover(userSave, cellSave);
    const previousSave = owners.find((save) => save.userid === cell.uid);
    if (previousSave?.worldid === worldid) {
      previousSave.outposts = previousSave.outposts.filter(([, , id]) => id !== baseid);
      if (previousSave.buildingresources) delete previousSave.buildingresources[`b${baseid}`];
      previousSave.resources = overworldResourcesWithCapacity(previousSave);
    }

    const currentTime = getCurrentDateTime();
    cellSave.saveuserid = currentUser.userid;
    cellSave.userid = userSave.userid;
    cellSave.homebaseid = userSave.homebaseid;
    cellSave.mapversion = MapRoomVersion.V2;
    cellSave.name = userSave.name;
    cellSave.worldid = worldid;
    cellSave.createtime = currentTime;
    cellSave.protected = currentTime + 12 * 60 * 60;
    cellSave.attacks = [];
    cellSave.resources = {};
    cellSave.tutorialstage = 205;
    cellSave.monsters = {};
    cellSave.takeoverDate = new Date();

    if (cellSave.type === BaseType.TRIBE) {
      cellSave.type = BaseType.OUTPOST;
      cellSave.buildingdata = {};
      cellSave.buildinghealthdata = {};
      cellSave.wmid = 0;
      cellSave.damage = 0;
      cellSave.destroyed = 0;
    }

    cell.uid = currentUser.userid;
    cell.base_type = MapRoomCell.OUTPOST;
    userSave.outposts = [...userSave.outposts.filter(([, , id]) => id !== baseid), [cell.x, cell.y, baseid]];
    userSave.resources = overworldResourcesWithCapacity(userSave);

    const isOrigin = cell.x === 0 && cell.y === 0;
    if (isOrigin) cell.world.name = `${currentUser.username} Server`;
    await em.flush();
    return isOrigin;
  });

  if (isOriginCell) await invalidateWorldsCache();

  ctx.status = Status.OK;
  ctx.body = { error: 0 };
};
