import { BaseType } from "../../enums/Base.js";
import { SaveKeys } from "../../enums/SaveKeys.js";
import { Status } from "../../enums/StatusCodes.js";
import { permissionErr } from "../../errors/errors.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import { postgres, redis } from "../../server.js";
import { scaledInfernoTribes } from "../../services/maproom/inferno/scaledInfernoTribes.js";
import { FilterFrontendKeys } from "../../utils/FrontendKey.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import type { KoaController } from "../../utils/KoaController.js";
import { logger } from "../../utils/logger.js";
import { BaseSaveSchema } from "../../schemas/BaseSaveSchema.js";
import { academyHandler } from "../base/save/handlers/academyHandler.js";
import { attackLootHandler } from "../base/save/handlers/attackLootHandler.js";
import { buildingDataHandler } from "../base/save/handlers/buildingDataHandler.js";
import { defenderLootHandler } from "../base/save/handlers/defenderLootHandler.js";
import { purchaseHandler } from "../base/save/handlers/purchaseHandler.js";
import { resourcesHandler } from "../base/save/handlers/resourceHandler.js";
import { damageProtection } from "../../services/maproom/v2/damageProtection.js";
import { advanceBuildingTimers } from "../../services/base/advanceBuildingTimers.js";
import { visibleCredits } from "../../services/user/shinyLock.js";
import { calculateBaseLevel } from "../../services/base/calculateBaseLevel.js";
import { isEventBase, saveEventBaseAttack } from "../../services/events/replayable/eventBases.js";
import { flushWithRaidLoot, raidLootForSave } from "../../services/base/recordRaidLoot.js";
import { getInfernoMapProgress } from "../../services/maproom/inferno/infernoMapProgress.js";
import { leaveInfernoMap2 } from "../../services/maproom/inferno/leaveInfernoMap2.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";

export const infernoSave: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  await postgres.em.populate(user, ["save", "infernosave"]);
  
  const userSave = user.save!;
  const userInfernoSave = user.infernosave;

  try {
    const body = ctx.request.body as Record<string, unknown>;
    const saveData = BaseSaveSchema.parse(body);

    // Fist attempt to find a user's Inferno base save
    const { basesaveid } = saveData;
    let baseSave = await postgres.em.findOne(Save, { basesaveid });

    // Otherwise, retrieve an event base or a moloch tribe and handle tribe save logic
    if (!baseSave) {
      const saveTribeAttack = isEventBase(saveData.baseid) ? saveEventBaseAttack : scaledInfernoTribes;
      const tribeSave = await saveTribeAttack(user, saveData);

      const filteredSave = FilterFrontendKeys(tribeSave);

      ctx.status = Status.OK;
      ctx.body = {
        error: 0,
        ...filteredSave,
      };
      return;
    }

    // Standard save logic for user or attacking another user
    if (baseSave.type !== BaseType.INFERNO) throw permissionErr();
    const isOwner = baseSave.saveuserid === user.userid;
    const isAttack = !isOwner && baseSave.attackid !== 0;
    const rankedRaid = isAttack ? raidLootForSave(baseSave, user.userid, saveData.attackid, saveData.lootreport) : undefined;

    if (!isOwner && baseSave.attackid === 0) throw permissionErr();

    const storedHealthData = baseSave.buildinghealthdata;

    for (const key of isAttack ? Save.attackSaveKeys : Save.saveKeys) {
      const value = body[key] as string;

      switch (key) {
        case "storedata":
          if (value) {
            const storedata = JSON.parse(value);
            if (storedata && typeof storedata === "object" && !Array.isArray(storedata)) {
              delete storedata.BEW;
              if (baseSave.storedata?.BEW) storedata.BEW = baseSave.storedata.BEW;
              baseSave.storedata = storedata;
            }
          }
          break;
        case SaveKeys.RESOURCES:
          resourcesHandler(baseSave, value);
          userSave.iresources = baseSave.resources;
          break;

        case SaveKeys.POINTS:
          baseSave.points = value.toString();
          break;

        case SaveKeys.BASEVALUE:
          baseSave.basevalue = value.toString();
          break;

        case SaveKeys.ACADEMY:
          academyHandler(ctx, baseSave);
          break;

        case SaveKeys.BUILDINGDATA:
          if (saveData.buildingdata == null) break;

          if (isAttack) {
            buildingDataHandler(saveData.buildingdata, baseSave);
          } else {
            baseSave[SaveKeys.BUILDINGDATA] = saveData.buildingdata;
          }
          break;

        default:
          if (value) {
            const save = baseSave as unknown as Record<string, unknown>;
            try {
              save[key] = JSON.parse(value);
            } catch (_) {
              save[key] = value;
            }
          }
      }
    }

    if (!isAttack && saveData.purchase) {
      if (saveData.purchase[0] === "BEW" && (!isOwner || baseSave.type !== BaseType.INFERNO)) throw permissionErr();
      purchaseHandler(ctx, saveData.purchase, baseSave);
    }

    if (isAttack && saveData.attackcreatures && userInfernoSave) {
      userInfernoSave.monsters = saveData.attackcreatures;
    }

    if (isAttack && !isOwner) {
      attackLootHandler(saveData.attackloot, userSave, SaveKeys.IRESOURCES);

      if (saveData.resources) {
        const defenderMainSave = await postgres.em.findOne(Save, {
          saveuserid: baseSave.saveuserid,
          type: BaseType.MAIN,
        });

        if (defenderMainSave) {
          defenderLootHandler(saveData.resources, defenderMainSave, SaveKeys.IRESOURCES);
          postgres.em.persist(defenderMainSave);

          baseSave.resources = { ...defenderMainSave.iresources };
        }
      }
    }

    if (isAttack) postgres.em.persist(userSave);

    if (isAttack && saveData.over) {
      baseSave.attackid = 0;
      baseSave.active_attack_log = null;
      await damageProtection(baseSave);
    }

    const now = getCurrentDateTime();

    if (isAttack && baseSave.buildingdata) {
      baseSave.buildingdata = advanceBuildingTimers(baseSave.buildingdata, storedHealthData, now - baseSave.savetime);
    }

    baseSave.id = baseSave.savetime;
    baseSave.savetime = now;

    if (baseSave.type === BaseType.INFERNO) {
      baseSave.level = calculateBaseLevel(baseSave.points, baseSave.basevalue);
    }

    if (!isAttack) {
      await redis.setex(`last-seen:inferno:${user.userid}`, 120, getCurrentDateTime().toString());
    }

    baseSave.champion = [];

    postgres.em.persist(baseSave);
    if (isOwner && baseSave.mapversion === MapRoomVersion.V2 && !getInfernoMapProgress(baseSave).canEnterMap2) {
      await leaveInfernoMap2(postgres.em, baseSave, userSave.worldid);
    }
    await flushWithRaidLoot(postgres.em, rankedRaid);

    const filteredSave = FilterFrontendKeys(baseSave);
    const credits = visibleCredits(user, userSave.credits);

    ctx.status = Status.OK;
    ctx.body = {
      error: 0,
      ...filteredSave,
      champion: [],
      credits,
      ...(isOwner ? { infernoMapProgress: getInfernoMapProgress(baseSave) } : {}),
    };
  } catch (err) {
    logger.error(`Failed to save inferno base for user: ${user.username}: ${err}`);

    if (err instanceof ClientSafeError) throw err;
    throw new Error("An unexpected error occurred while saving this base.");
  }
};
