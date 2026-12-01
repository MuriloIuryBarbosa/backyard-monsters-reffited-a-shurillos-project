import { devConfig } from "../../../../config/GameConfig.js";
import { BaseType } from "../../../../enums/Base.js";
import { INFERNO_DESCENT_IDS, isInfernoDescentBase } from "../../../../enums/Tribes.js";
import { InfernoMaproom } from "../../../../database/models/infernomaproom.model.js";
import { Save } from "../../../../database/models/save.model.js";
import { User } from "../../../../database/models/user.model.js";
import { postgres } from "../../../../server.js";

/**
 * Handles the initial descent into the Inferno cavern.
 *
 * Returns the player's main save populated with 13 descent tribe entries
 * (baseids 201–213) in wmstatus. These are the static Moloch tribes the
 * client displays on the descent screen before the player reaches the
 * Inferno map room.
 *
 * Subsequent loads preserve completed stages and restore missing entries.
 *
 * @param {User} user - The authenticated user entering the Inferno
 * @returns {Promise<Save>} The player's main save with descent tribes set in wmstatus
 */
export const infernoModeDescent = async (user: User) => {
  const { userid } = user.save!;

  const baseSave = await postgres.em.findOne(Save, { userid, type: BaseType.MAIN });

  if (!baseSave) throw new Error(`Main save not found for user: ${user.username}`);

  const existingRoom = await postgres.em.findOne(InfernoMaproom, { userid });
  const maproom = existingRoom ?? await InfernoMaproom.setupInfernoMapRoomData(postgres.em, user);
  const statuses = new Map(baseSave.wmstatus.map(([id, , destroyed]) => [id, destroyed]));
  const defeated = new Map((maproom.tribedata ?? []).map(({ baseid, destroyed }) => [Number(baseid), destroyed]));
  const tribes = INFERNO_DESCENT_IDS.map((id, index) => [
    id, index + 1, defeated.get(id) ?? statuses.get(id) ?? Number(devConfig.skipDescent),
  ]);
  const wmstatus = [...baseSave.wmstatus.filter(([id]) => !isInfernoDescentBase(id)), ...tribes];

  baseSave.wmstatus = wmstatus;
  await postgres.em.flush();

  return baseSave;
};
