import { describe, expect, test } from "bun:test";
import { DEFAULT_KRALLEN_RULES, krallenRulesAt } from "../src/config/KrallenConfig.js";
import { Reward } from "../src/enums/Rewards.js";
import { getFlags } from "../src/game-data/flags.js";
import { mergeSavedRewards } from "../src/services/base/mergeSavedRewards.js";
import { getCurrentRound, getRoundEnd, isKrallenOpen } from "../src/services/events/krallen/krallenRound.js";
import { GameEvent } from "../src/enums/GameEvent.js";
import { getActiveEvents, getScheduledEvent } from "../src/services/events/calendar/eventCalendar.js";
import { moderationCalendar } from "../src/services/events/calendar/calendarManagement.js";
import { resetInvasionWaves } from "../src/services/events/wmi/invasionUtils.js";
import { getInvasionFlags } from "../src/services/events/wmi/getInvasionFlags.js";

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

test("an expired manual invasion does not hide the recurring calendar", () => {
  const now = Date.parse("2027-01-11T12:00:00Z") / 1000;
  expect(getScheduledEvent(GameEvent.WMI1, now)?.start).toBe(Date.parse("2027-01-10T00:00:00Z") / 1000);
  expect(getActiveEvents(now).map(round => round.event)).toContain(GameEvent.WMI1);
  expect(getInvasionFlags({}, now)).toMatchObject({ activeInvasion: "wmi1", invasionpop: 4 });
});

test("moderators can start, schedule and disable every calendar event independently", () => {
  const now = firstRoundEnd + 86400;
  const controls = {
    [GameEvent.MONSTER_MADNESS]: { enabled: true, startAt: now - 60 },
    [GameEvent.BRUKKARG_WAR]: { enabled: true, startAt: now + 3600 },
    [GameEvent.CREATURE_CARNAGE]: { enabled: false, startAt: now - 60 },
  };
  const events = moderationCalendar(controls, now);
  expect(events).toHaveLength(9);
  expect(events.find(event => event.event === GameEvent.MONSTER_MADNESS)).toMatchObject({ state: "active", start: now - 60 });
  expect(events.find(event => event.event === GameEvent.BRUKKARG_WAR)).toMatchObject({ state: "countdown", start: now + 3600 });
  expect(events.find(event => event.event === GameEvent.CREATURE_CARNAGE)).toMatchObject({ state: "disabled", start: null });
  const flags = getFlags({ revision: 1, krallenEnabled: true, krallenStartAt: now, schedule: [], calendar: controls,
    daveClubEnabled: false }, {}, now);
  expect(flags.activeevents.map(event => event.id)).toContain(6);
  expect(flags.activeevents.map(event => event.id)).not.toContain(1);
  expect(flags).toMatchObject({ dave_club_enabled: 0, dave_club_for_all: 0, dave_club_until: 0 });
});

test("Halloween retains the annual three-day schedule and supports manual dates and disabling", () => {
  const start = Date.parse("2027-10-30T00:00:00Z") / 1000;
  expect(getScheduledEvent(GameEvent.HALLOWEEN, start)).toMatchObject({ start, end: start + 3 * 86400 });
  expect(getScheduledEvent(GameEvent.HALLOWEEN, start, { halloween: { enabled: false, startAt: null } })).toBeNull();
  expect(getScheduledEvent(GameEvent.HALLOWEEN, firstRoundEnd, { halloween: { enabled: true, startAt: firstRoundEnd } }))
    .toMatchObject({ start: firstRoundEnd, end: firstRoundEnd + 3 * 86400 });
});

test("a new invasion edition resets waves once, even when the previous edition was stopped early", () => {
  const now = firstRoundEnd + 86400;
  const stats = { wmi2_wave: 112, lastWmi2EventEnd: now + 86400 };
  const controls = { wmi2: { enabled: true, startAt: now }, wmi1: { enabled: false, startAt: null } };
  resetInvasionWaves(stats, controls, now);
  expect(stats.wmi2_wave).toBe(100);
  stats.wmi2_wave = 103;
  resetInvasionWaves(stats, controls, now + 60);
  expect(stats.wmi2_wave).toBe(103);
});
