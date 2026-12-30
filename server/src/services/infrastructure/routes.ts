import type Router from "@koa/router";
import type { Context, Middleware, Next } from "koa";
import { Env } from "../../enums/Env.js";
import { Status } from "../../enums/StatusCodes.js";
import { SessionType } from "../../enums/SessionType.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { infrastructureLimiter } from "../../middleware/rateLimiters.js";
import { logger } from "../../utils/logger.js";
import { containerId, infrastructure, infrastructureAccess } from "./monitor.js";
import { pages, type Page } from "./views.js";

const prefix = "/moderation/infrastructure/";
const missing = () => new ClientSafeError({ status: Status.NOT_FOUND, message: "Container indisponível.", data: {} });

async function infraOnly(ctx: Context, next: Next) {
  const allowed = ctx.authUser && infrastructureAccess(ctx.authUser) && ctx.sessionType === SessionType.WEBSITE &&
    (process.env.ENV !== Env.PROD || ctx.secure);
  logger.info("Infrastructure access {operation} by account {userId} allowed={allowed}", {
    operation: ctx._matchedRoute, userId: ctx.authUser?.userid, allowed: !!allowed,
  });
  if (!allowed) throw new ClientSafeError({ status: Status.FORBIDDEN, message: "Esta função exige acesso administrativo por uma sessão autorizada.", data: {} });
  await next();
}

export function registerInfrastructureRoutes(website: Router, websiteAuth: Middleware) {
  for (const page of Object.keys(pages) as Page[]) {
    website.get(prefix + page, websiteAuth, infraOnly, infrastructureLimiter, (ctx) => { ctx.body = infrastructure.page(page); });
  }
  website.get(prefix + "alerts", websiteAuth, infraOnly, infrastructureLimiter, async (ctx) => { ctx.body = await infrastructure.alerts(); });
  website.get(prefix + "metrics/history", websiteAuth, infraOnly, infrastructureLimiter, async (ctx) => {
    ctx.body = await infrastructure.history(ctx.query);
  });
  website.get(prefix + "logs", websiteAuth, infraOnly, infrastructureLimiter, async (ctx) => { ctx.body = await infrastructure.logs(ctx.query); });
  website.get(prefix + "docker/containers/:id", websiteAuth, infraOnly, infrastructureLimiter, (ctx) => {
    const result = infrastructure.container(containerId.parse(ctx.params.id));
    if (!result) throw missing();
    ctx.body = result;
  });
  website.get(prefix + "docker/containers/:id/logs", websiteAuth, infraOnly, infrastructureLimiter, async (ctx) => {
    const result = await infrastructure.logs(ctx.query, containerId.parse(ctx.params.id));
    if (!result) throw missing();
    ctx.body = result;
  });
}
