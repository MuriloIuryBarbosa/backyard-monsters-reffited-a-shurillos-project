import { expect, test } from "bun:test";
import type { Context } from "koa";
import type { Save } from "../src/database/models/save.model.js";
import { BaseType } from "../src/enums/Base.js";
import { purchaseHandler } from "../src/controllers/base/save/handlers/purchaseHandler.js";

function workerAccount(credits = 7500) {
  const main = { saveuserid: 1, type: BaseType.MAIN, credits, storedata: {} } as Save;
  const inferno = { saveuserid: 1, type: BaseType.INFERNO, storedata: {} } as Save;
  const ctx = { authUser: { userid: 1, save: main, shiny_locked: false } } as unknown as Context;
  return { main, inferno, ctx };
}

test("each main yard has its own four extra workers and the same progressive costs", () => {
  const { main, inferno, ctx } = workerAccount();
  for (const yard of [main, inferno]) {
    for (const [index, cost] of [250, 500, 1000, 2000].entries()) {
      const balance = main.credits;
      purchaseHandler(ctx, ["BEW", 1, index + 1], yard);
      expect(yard.storedata?.BEW.q).toBe(index + 1);
      expect(main.credits).toBe(balance - cost);
    }
    expect(() => purchaseHandler(ctx, ["BEW", 1, 5], yard)).toThrow();
    expect(yard.storedata?.BEW.q).toBe(4);
  }
  expect(main.credits).toBe(0);
});

test("worker purchases reject stale confirmations, invalid quantities, outposts and locked accounts", () => {
  const { main, inferno, ctx } = workerAccount(800);
  purchaseHandler(ctx, ["BEW", 1], inferno); // Older clients omit the confirmation.
  expect(main.credits).toBe(550);
  for (const purchase of [["BEW", 1, 1], ["BEW", 0], ["BEW", -1], ["BEW", 2]] as const) {
    expect(() => purchaseHandler(ctx, [...purchase], inferno)).toThrow();
  }
  const outpost = { ...inferno, type: BaseType.OUTPOST } as Save;
  expect(() => purchaseHandler(ctx, ["BEW", 1], outpost)).toThrow();
  ctx.authUser.shiny_locked = true;
  expect(() => purchaseHandler(ctx, ["BEW", 1, 2], inferno)).toThrow();
  expect(inferno.storedata?.BEW.q).toBe(1);
  expect(main.credits).toBe(550);
  ctx.authUser.shiny_locked = false;
  purchaseHandler(ctx, ["BEW", 1, 2], inferno);
  expect(() => purchaseHandler(ctx, ["BEW", 1, 3], inferno)).toThrow();
  expect(inferno.storedata?.BEW.q).toBe(2);
  expect(main.credits).toBe(50);
});
