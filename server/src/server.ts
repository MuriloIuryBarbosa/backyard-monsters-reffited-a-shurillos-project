import Koa, { type Next } from "koa";
import bodyParser from "koa-bodyparser";
import serve from "koa-static";
import ormConfig from "./mikro-orm.config.js";
import router from "./app.routes.js";

import { RedisClient } from "bun";
import { MikroORM, RequestContext } from "@mikro-orm/core";
import { PostgreSqlDriver } from "@mikro-orm/postgresql";
import { logger } from "./utils/logger.js";
import { ascii_node } from "./utils/ascii_art.js";
import { ErrorInterceptor } from "./middleware/clientSafeError.js";
import { processLanguagesFile } from "./middleware/processLanguageFile.js";
import { logMissingAssets, requestLogging } from "./middleware/requestLogging.js";
import { corsCacheControl } from "./middleware/corsCacheControlSetup.js";
import { isStaticPath } from "./utils/staticPaths.js";
import { Env } from "./enums/Env.js";
import { initAnticheat } from "./scripts/anticheat/anticheat.js";
import { initialize as initVersionManifest } from "./config/VersionManifestConfig.js";
import { startChatServer } from "./chat/chatServer.js";
import { initGateway } from "./chat/chatGateway.js";
import { CHAT_ENABLED } from "./config/ChatConfig.js";
import { exitOnRedisReconnect } from "./utils/redisReconnectGuard.js";
import { startMonthlyShinyScheduler } from "./services/launcher/monthlyShiny.js";
import { infrastructure } from "./services/infrastructure/monitor.js";
import type { PostgresEM } from "./types/PostgresEM.js";

export const app = new Koa();
app.proxy = true;
app.proxyIpHeader = process.env.PROXY_IP_HEADER || "CF-Connecting-IP";
app.maxIpsCount = 1;

export const PORT = process.env.PORT || 3001;
export const BASE_URL = process.env.BASE_URL;

export const postgres = {} as {
  orm: MikroORM<PostgreSqlDriver>;
  em: PostgresEM;
};

export const redis = new RedisClient(process.env.REDIS_URL);

exitOnRedisReconnect(redis, "Redis", () => logger.info(`Connected to Redis server`));

redis.onclose = (err) => logger.error(`Redis disconnected: ${err.message}`);

// Initialize MikroORM, Redis, and start the Koa server
(async () => {
  postgres.orm = await MikroORM.init<PostgreSqlDriver>(ormConfig);
  postgres.em = postgres.orm.em;

  if (process.env.ENV !== Env.PROD) {
    try {
      await postgres.orm.migrator.up();
      logger.info("Database migrations applied");
    } catch (err) {
      logger.error(`Database migration failure: ${err}`);
    }
  }

  await redis.connect();

  await initGateway();
  if (CHAT_ENABLED) startChatServer();

  app.use(corsCacheControl);
  app.use(bodyParser({ enableTypes: ["json", "form"], jsonLimit: "8mb", formLimit: "8mb"}));
  app.use((_, next: Next) => RequestContext.create(postgres.orm.em, next));

  // Logs
  app.use(logMissingAssets);
  if (process.env.ENV !== Env.LOCAL) app.use(requestLogging);

  // Serve static files
  app.use(processLanguagesFile);

  const staticFiles = serve("public/");
  app.use((ctx, next) => {
    if (!isStaticPath(ctx.path)) return next();
    if (["/", "/index.html", "/painel", "/painel/", "/painel/index.html"].includes(ctx.path)) {
      ctx.set("Cache-Control", "no-cache");
      ctx.set("Content-Security-Policy",
        "default-src 'self'; img-src 'self' blob:; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    }
    return staticFiles(ctx, next);
  });

  process.on("unhandledRejection", (reason, promise) => {
    logger.error(`Unhandled Rejection at: ${promise} reason: ${reason}`);
  });

  app.use(ErrorInterceptor);

  // Routes
  app.use(router.routes());
  app.use(router.allowedMethods());

  await initVersionManifest();
  await initAnticheat();

  startMonthlyShinyScheduler(postgres.em);
  infrastructure.start(postgres.em);

  app.listen(PORT, () => {
    console.log(`
${ascii_node}
Server running on: ${BASE_URL}:${PORT}
    `);
  });
})().catch((e) => {
  logger.error(`Startup failed: ${e}`);
  process.exit(1);
});
