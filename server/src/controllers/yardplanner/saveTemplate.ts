import { Status } from "../../enums/StatusCodes.js";
import { plannerTemplateInput, saveYardTemplate } from "../../services/yardplanner/templates.js";
import type { KoaController } from "../../utils/KoaController.js";

/**
 * Controller to handle saving a Yard Planner slot/template for the authenticated user.
 * 
 * If a template with the same slot ID already exists, it will be overwritten. 
 * Otherwise, a new template will be added.
 * 
 * @param {Context} ctx - The Koa context object, which includes the authenticated user and request body.
 * @returns {Promise<void>} - A promise that resolves when the controller is complete.
 */
export const saveTemplate: KoaController = async (ctx) => {
  const templates = await saveYardTemplate(ctx.authUser, plannerTemplateInput.parse(ctx.request.body));

  ctx.status = Status.OK;
  ctx.body = {
    error: 0,
    ...templates,
  };
};
