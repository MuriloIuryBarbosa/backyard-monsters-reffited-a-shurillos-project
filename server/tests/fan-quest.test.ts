import { expect, test } from "bun:test";
import { hasCompletedFanQuest, mergeFanQuest, VERIFIED_TIKTOK_FAN } from "../src/services/base/fanQuest.js";

test("Fan-Tástico preserves completed legacy accounts and verified followers", () => {
  expect(hasCompletedFanQuest({ fan: 1, quests: { FAN: 1 }, storedata: {} })).toBe(false);
  expect(hasCompletedFanQuest({ fan: 0, quests: { FAN: "2" }, storedata: {} })).toBe(true);
  expect(hasCompletedFanQuest({ fan: 0, quests: {}, storedata: { QFAN: { q: 1 } } })).toBe(true);
  expect(hasCompletedFanQuest({ fan: VERIFIED_TIKTOK_FAN, quests: {}, storedata: {} })).toBe(true);
});

test("Fan-Tástico keeps the server completion through stale saves and preserves other missions", () => {
  expect(mergeFanQuest('{"FAN":2,"fan":2,"C0":2}', false)).toEqual({ C0: 2 });
  expect(mergeFanQuest('{"C0":2}', true)).toEqual({ C0: 2, FAN: 2 });
});
