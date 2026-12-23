import { expect, test } from "bun:test";
import Koa from "koa";
import { MAX_FRIENDS } from "../src/config/FriendConfig.js";
import { User } from "../src/database/models/user.model.js";
import { giftLimiter } from "../src/middleware/rateLimiters.js";

test("a full friend list can receive gifts while requests remain limited per account", async () => {
  const app = new Koa();
  app.use(async (ctx, next) => {
    ctx.authUser = Object.assign(new User(), { userid: Number(ctx.get("X-Test-User")) });
    await next();
  });
  app.use(giftLimiter);
  app.use((ctx) => { ctx.status = 204; });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not start");
  const url = `http://127.0.0.1:${address.port}`;
  const send = (user: number) => fetch(url, { headers: { "X-Test-User": String(user) } });
  try {
    for (let i = 0; i < MAX_FRIENDS; i++) expect((await send(1)).status).toBe(204);
    for (let i = 0; i < MAX_FRIENDS; i++) expect((await send(1)).status).toBe(204);
    expect((await send(1)).status).toBe(429);
    expect((await send(2)).status).toBe(204);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}, 30000);
