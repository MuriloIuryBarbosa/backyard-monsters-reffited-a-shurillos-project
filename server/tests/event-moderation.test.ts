import { describe, expect, test } from "bun:test";
import { DEFAULT_KRALLEN_RULES, krallenRulesAt } from "../src/config/KrallenConfig.js";
import { Reward } from "../src/enums/Rewards.js";
import { getFlags } from "../src/game-data/flags.js";
import { mergeSavedRewards } from "../src/services/base/mergeSavedRewards.js";
import { getCurrentRound, getRoundEnd, isKrallenOpen } from "../src/services/events/krallen/krallenRound.js";

const firstRoundEnd = Date.parse("2026-12-07T00:00:00Z") / 1000;
const nextRules = { ...DEFAULT_KRALLEN_RULES, award: 100_000_000, upgrade: 300_000_000 };
const schedule = [{ effectiveAt: firstRoundEnd, rules: nextRules }];

describe("Krallen moderation", () => {
  test("begins new rules on the Monday UTC round boundary", () => {
    expect(getRoundEnd(firstRoundEnd - 1)).toBe(firstRoundEnd);
    expect(getRoundEnd(firstRoundEnd)).toBe(firstRoundEnd + 7 * 86400);
    expect(krallenRulesAt(schedule, firstRoundEnd - 1)).toEqual(DEFAULT_KRALLEN_RULES);
    expect(krallenRulesAt(schedule, firstRoundEnd)).toEqual(nextRules);
  });

  test("settles a saved round against the rules that were in effect during the round", () => {
    const loot = 150_000_000;
    const previousRound = { krallen: { roundEnd: firstRoundEnd, loot, wins: 1, tier: 1 } };
    expect(getCurrentRound(previousRound, schedule, firstRoundEnd)).toMatchObject({ loot: 0, wins: 0, tier: 0 });

    const nextRoundEnd = getRoundEnd(firstRoundEnd);
    const nextRound = { krallen: { roundEnd: nextRoundEnd, loot, wins: 0 } };
    expect(getCurrentRound(nextRound, schedule, nextRoundEnd)).toMatchObject({ loot: 0, wins: 1, tier: 1 });
  });

  test("respects the scheduled opening and the global switch", () => {
    const settings = {
      revision: 1, krallenEnabled: true, krallenStartAt: firstRoundEnd, schedule,
    };
    expect(isKrallenOpen(settings, firstRoundEnd - 1)).toBe(false);
    expect(isKrallenOpen(settings, firstRoundEnd)).toBe(true);
    expect(isKrallenOpen({ ...settings, krallenEnabled: false }, firstRoundEnd)).toBe(false);
  });
});

test("players can save DAVE Club rewards while server-owned rewards are preserved", () => {
  const korath = { id: Reward.KORATH, value: 1 };
  const goldenDave = { id: Reward.GOLDEN_DAVE, value: 1 };
  const stored = { [Reward.KORATH]: korath };
  const saved = { [Reward.GOLDEN_DAVE]: goldenDave };
  expect(mergeSavedRewards(stored, saved)).toEqual({ ...stored, ...saved });
});

test("DAVE Club is available without membership data even while Krallen is disabled", () => {
  const settings = { revision: 0, krallenEnabled: false, krallenStartAt: firstRoundEnd, schedule: [] };
  expect(getFlags(settings, {}, firstRoundEnd)).toMatchObject({
    krallen: 0, subscriptions: 1, dave_club_enabled: 1, dave_club_for_all: 1,
  });
});
