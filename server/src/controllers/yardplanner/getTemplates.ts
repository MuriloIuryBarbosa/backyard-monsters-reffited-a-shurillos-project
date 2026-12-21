import { Status } from "../../enums/StatusCodes.js";
import { getYardTemplates, plannerYard } from "../../services/yardplanner/templates.js";
import type { KoaController } from "../../utils/KoaController.js";

/**
 * Controller to handle the retrieval of Yard Planner slots/templates for the authenticated user.
 * 
 * @param {Context} ctx - The Koa context object, which includes the authenticated user.
 * @returns {Promise<void>} - A promise that resolves when the controller is complete.
 */
export const getTemplates: KoaController = async (ctx) => {
  const body = ctx.request.body as { yard?: unknown } | undefined;
  const yard = plannerYard.parse(ctx.query.yard ?? body?.yard);
  const templates = await getYardTemplates(ctx.authUser, yard);

  ctx.status = Status.OK;
  ctx.body = {
    error: 0,
    ...templates,
  };
};
