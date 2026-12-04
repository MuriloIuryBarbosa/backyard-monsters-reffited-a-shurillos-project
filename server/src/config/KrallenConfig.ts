import { MapRoomVersion } from "../enums/MapRoom.js";

export const KRALLEN_TIME_ZONE = "UTC";

export const KRALLEN_START_TIME = 1792774800;

export const KRALLEN_ROUND_END_WEEKDAY = 1;

export const KRALLEN_ROUND_DAYS = 7;

export const KRALLEN_MIN_TOWN_HALL = 6;

export const KRALLEN_MAP_ROOMS = [MapRoomVersion.V2, MapRoomVersion.V3];

export const KRALLEN_AWARD_THRESHOLD = 250_000_000;

export const KRALLEN_UPGRADE_THRESHOLD = 750_000_000;

export const KRALLEN_KEPT_UPGRADE_THRESHOLD = KRALLEN_UPGRADE_THRESHOLD - KRALLEN_AWARD_THRESHOLD;

export const KRALLEN_SPECIAL2_THRESHOLD = 7_000_000_000;

export const KRALLEN_WINS_TO_KEEP = 5;

export const KRALLEN_MAX_LEVEL = 5;

export const KRALLEN_CHAMPION_TYPE = 5;

export const DEFAULT_KRALLEN_RULES = {
  minTownHall: KRALLEN_MIN_TOWN_HALL,
  mapRooms: KRALLEN_MAP_ROOMS,
  award: KRALLEN_AWARD_THRESHOLD,
  upgrade: KRALLEN_UPGRADE_THRESHOLD,
};

export type KrallenRules = typeof DEFAULT_KRALLEN_RULES;

export type ScheduledKrallenRules = { effectiveAt: number; rules: KrallenRules };

export const krallenRulesAt = (schedule: ScheduledKrallenRules[], at: number): KrallenRules =>
  schedule.findLast((entry) => entry.effectiveAt <= at)?.rules ?? DEFAULT_KRALLEN_RULES;
