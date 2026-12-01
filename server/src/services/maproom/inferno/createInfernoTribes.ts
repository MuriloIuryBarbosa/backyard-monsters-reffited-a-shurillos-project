import { InfernoTribeScale, isInfernoDescentBase } from "../../../enums/Tribes.js";
import { InfernoMaproom } from "../../../database/models/infernomaproom.model.js";
import { Save } from "../../../database/models/save.model.js";
import { User } from "../../../database/models/user.model.js";
import { postgres } from "../../../server.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { calculateBaseLevel } from "../../base/calculateBaseLevel.js";

export interface TribeDetails {
  minTribeId: number;
  maxLevel: number;
}

export type TribeScaleConfig = Record<InfernoTribeScale, TribeDetails>;

type InfernoTribeSave = Pick<Save, "userid" | "points" | "basevalue" | "wmstatus">;

/**
 * Returns an array of scaled tribes based on the player's level.
 *
 * Tribes are selected based on the following scaling configuration:
 * - Levels: 1-10 (LOW)
 * - Levels: 11-20 (MID)
 * - Levels: 21+ (HIGH)
 *
 * Example: if the player is level 5, it will select tribes within the LOW range.
 * which consists of tribe IDs at range 214-220 retrieved from
 * `molochTribes.ts`.
 *
 * Tribes are respawned if they have been destroyed for more than 1 hour,
 * by resetting their values in both the maproom table and wmstatus field
 * in the save table.
 *
 * Notes: The client only ever displays 7 tribes at a time, and has a filter
 * to only show tribes within a range of 10 levels.
 *
 * @param {InfernoTribeSave} save - the player's Inferno yard
 * @param {TribeScaleConfig} tribes - scaling configuration for tribes
 * @returns
 */
export const createInfernoTribes = async (save: InfernoTribeSave, tribes: TribeScaleConfig) => {
  const { userid, wmstatus } = save;
  const playerLevel = calculateBaseLevel(save.points, save.basevalue);
  const levelPattern = [-2, -1, 0, 0, 0, 1, 3];

  const oneHour = 1 * 60 * 60;
  const currentTime = getCurrentDateTime();

  let scale: InfernoTribeScale;
  let persist = false;

  if (playerLevel <= tribes[InfernoTribeScale.LOW].maxLevel) {
    scale = InfernoTribeScale.LOW;
  } else if (playerLevel <= tribes[InfernoTribeScale.MID].maxLevel) {
    scale = InfernoTribeScale.MID;
  } else {
    scale = InfernoTribeScale.HIGH;
  }

  const { minTribeId } = tribes[scale];
  const tribeIds = Array.from({ length: 7 }, (_, i) => minTribeId + i);

  let maproomInferno = await postgres.em.findOne(InfernoMaproom, { userid });

  if (!maproomInferno) {
    const user = await postgres.em.findOne(User, { userid });

    if (!user) throw new Error(`User not found for userid: ${userid}`);

    maproomInferno = await InfernoMaproom.setupInfernoMapRoomData(postgres.em, user);
  }

  const tribeIdSet = new Set(tribeIds);

  const savedTribes = maproomInferno.tribedata ?? [];
  const currentTribes = savedTribes.filter(({ baseid }) => tribeIdSet.has(Number(baseid)));

  for (const tribe of currentTribes) {
    const canRespawn = tribe.destroyedAt && (currentTime - tribe.destroyedAt > oneHour);

    if (tribe.destroyed && canRespawn) {
      const status = wmstatus.findIndex(
        (status) => status[0] === Number(tribe.baseid)
      );

      if (status !== -1) wmstatus[status][2] = 0;

      // Reset tribe data
      tribe.destroyed = 0;
      tribe.destroyedAt = undefined;
      tribe.tribeHealthData = {};
      tribe.monsters = undefined;
      persist = true;
    }
  }

  maproomInferno.tribedata = [...savedTribes.filter(({ baseid }) => isInfernoDescentBase(baseid)), ...currentTribes];

  if (persist) {
    postgres.em.persist(maproomInferno);
    await postgres.em.flush();
  }

  return tribeIds.map((tribeId, i) => {
    const patternIndex = i % levelPattern.length;
    const tribeLevel = Math.max(1, playerLevel + levelPattern[patternIndex]);

    const tribe = currentTribes.find(({ baseid }) => Number(baseid) === tribeId);
    const tribeStatus = wmstatus.find((status) => status[0] === tribeId);
    const isDestroyed = tribe?.destroyed ?? tribeStatus?.[2] ?? 0;

    return [tribeId, tribeLevel, isDestroyed];
  });
};
