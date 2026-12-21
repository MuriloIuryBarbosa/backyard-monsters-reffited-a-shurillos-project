import { molochTribes } from "../../../../game-data/tribes/inferno/molochTribes.js";
import { InfernoMaproom, type TribeData } from "../../../../database/models/infernomaproom.model.js";
import { Save } from "../../../../database/models/save.model.js";
import { User } from "../../../../database/models/user.model.js";
import { postgres } from "../../../../server.js";
import { isInfernoMap2BaseId } from "../../../../services/maproom/inferno/infernoMap2Tribes.js";
import { viewInfernoMap2Tribe } from "../../../../services/maproom/inferno/infernoMap2TribeView.js";

export const infernoModeView = async (user: User, baseid: string) => {
  if (isInfernoMap2BaseId(baseid)) return viewInfernoMap2Tribe(postgres.em, user, baseid);
  const save = await postgres.em.findOne(Save, { baseid });

  if (save) return save;

  const maproomInferno = await postgres.em.findOne(InfernoMaproom, {
    userid: user.userid,
  });

  if (!maproomInferno) throw new Error(`Inferno maproom not found for user: ${user.username}`);

  let existingTribe = maproomInferno.tribedata.find(
    (tribe) => tribe.baseid === baseid
  );

  if (!existingTribe) {
    const newTribe: TribeData = { baseid, tribeHealthData: {} };

    maproomInferno.tribedata.push(newTribe);
    postgres.em.persist(maproomInferno);
    await postgres.em.flush();
  }

  const tribeData = molochTribes.find((tribe) => tribe.baseid === baseid)!;

  return Object.assign(new Save(), {
    ...tribeData,
    baseid,
    buildinghealthdata: existingTribe?.tribeHealthData || {},
    monsters: existingTribe?.monsters ?? tribeData.monsters,
  });
};
