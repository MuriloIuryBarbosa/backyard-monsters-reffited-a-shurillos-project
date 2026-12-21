import { z } from "zod";
import { postgres } from "../../../server.js";
import { MapRoom2 } from "../../../enums/MapRoom.js";
import { Status } from "../../../enums/StatusCodes.js";
import { mapRoomDisabledErr, permissionErr } from "../../../errors/errors.js";
import { devConfig } from "../../../config/GameConfig.js";
import type { KoaController } from "../../../utils/KoaController.js";
import { joinOrCreateWorld } from "../../../services/maproom/v2/joinOrCreateWorld.js";
import { getInfernoMap2Area } from "../../../services/maproom/inferno/infernoMap2Area.js";

const areaSchema = z.object({
  x: z.coerce.number().int().min(0).max(MapRoom2.WIDTH - 1).optional(),
  y: z.coerce.number().int().min(0).max(MapRoom2.HEIGHT - 1).optional(),
}).refine(({ x, y }) => (x === undefined) === (y === undefined));

/** The first entrance allocates the player's own cell after the completed building requirements are checked. */
export const enterInfernoMap2: KoaController = async ctx => {
  if (!devConfig.infernoMaproom) throw mapRoomDisabledErr();
  const user = ctx.authUser;
  await postgres.em.populate(user, ["infernosave"]);
  if (!user.infernosave) throw permissionErr();
  await joinOrCreateWorld(user, user.infernosave);
  ctx.status = Status.OK;
  ctx.body = { error: 0, ...await getInfernoMap2Area(postgres.em, user.infernosave) };
};

export const readInfernoMap2: KoaController = async ctx => {
  if (!devConfig.infernoMaproom) throw mapRoomDisabledErr();
  const { x, y } = areaSchema.parse(ctx.request.body ?? {});
  const user = ctx.authUser;
  await postgres.em.populate(user, ["infernosave"]);
  if (!user.infernosave || user.infernosave.saveuserid !== user.userid) throw permissionErr();
  const center = x !== undefined && y !== undefined ? { x, y } : undefined;
  ctx.status = Status.OK;
  ctx.body = { error: 0, ...await getInfernoMap2Area(postgres.em, user.infernosave, center) };
};
