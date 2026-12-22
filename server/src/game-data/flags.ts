import { devConfig } from "../config/GameConfig.js";
import { getInvasionFlags } from "../services/events/wmi/getInvasionFlags.js";
import { getReplayableEventFlags } from "../services/events/calendar/getReplayableEventFlags.js";
import type { User } from "../database/models/user.model.js";
import type { EventSettings } from "../services/events/eventSettings.js";
import { isInKrallenMapRoom, isKrallenOpen } from "../services/events/krallen/krallenRound.js";
import { getCurrentDateTime } from "../utils/getCurrentDateTime.js";
import {
  KRALLEN_ROUND_DAYS,
  KRALLEN_SPECIAL2_THRESHOLD,
  krallenRulesAt,
} from "../config/KrallenConfig.js";

/**
 * Configuration flags for game settings.
 * These flags are used to enable/disable features in game.
 */
const getDefaultFlags = () => ({
  // Platforms:
  viximo: 0,
  kongregate: 0,
  discordOldEnough: 0,

  // Settings:
  maproom: 1,
  maproom2: 0, // controlled by baseLoad.ts based on town hall level
  mr2upgraded: 0,
  inferno: devConfig.inferno ? 1 : 0,
  infernoMapBlocked: devConfig.infernoMaproom ? 1 : 0,
  showProgressBar: 0,
  gamestats: 0,
  logfps: 0,
  templog: 0,
  gamestatsb: 1,
  split_loadtime: 1,
  split2: 0,
  splituserid2: 15151832,
  split: 0,
  splituserid: 14619212,
  efl: 200,
  sal: 0,
  numchatrooms: 0,
  savedelay: 3,
  fb_api_curl_timeout: 2,
  pageinterval: 25,
  empire_value_limit: 831186222,
  nwm_relocate: 1,
  attacking: 1,
  attacklog: 1,
  messaging: devConfig.allowedMessageType.message ? 1 : 0,
  sroverlay: 0,
  leaderboard: 1,
  fanfriendbookmarkquests: 1,
  ticker: 0,
  chat: 2, // Enable chat (0=disabled, 1=no display, 2=display)
  invites: 1,
  gifts: 1,
  event1: 1,
  event2: 0,
  iframestart_override: 0,
  mushrooms: 1,
  chatwhitelist: "",
  chatblacklist: 0,
  welcome_email: 1,
  email_reengagement: 1,
  countrycodeblacklist: "",
  radio: 1,
  plinko: 0,
  midgameIncentive: 0,
  showFBCEarn: 1,
  trialpayDealspot: 1,
  showFBCDaily: 0,
  validate_percent: 0,
  autoban_validate_fail: 0,
  autoban_client: 0,
  yp_version: 2,
  saveicon: 1,
  event3start: 1364313600,
  event3end: 1364832000,
  currencystart: 1362168000,
  currencyend: 1362340800,
  updating: 0,
  topups: 1,
  topup_gifts: 1,
  gamedebug: 1,
});

export const getFlags = (settings: EventSettings, user: Pick<User, "save">, now = getCurrentDateTime()) => {
  const rules = krallenRulesAt(settings.schedule, now);
  return {
    ...getDefaultFlags(),
    ...getInvasionFlags(settings.calendar, now),
    ...getReplayableEventFlags(settings.calendar, now),
    maproom3: Number(settings.map3Enabled ?? true),
    krallen: Number(isKrallenOpen(settings, now) && !!user.save && isInKrallenMapRoom(user.save, rules)),
    krallen_min_town_hall: rules.minTownHall,
    krallen_duration: KRALLEN_ROUND_DAYS,
    krallen_award_threshold: rules.award,
    krallen_special1_award_threshold: rules.upgrade,
    krallen_special2_award_threshold: KRALLEN_SPECIAL2_THRESHOLD,
    subscriptions: 1,
    subscriptions_ab: 0,
    subscriptions_ab_admin: 0,
    dave_club_enabled: Number(settings.daveClubEnabled ?? true),
    dave_club_for_all: Number(settings.daveClubEnabled ?? true),
    // Launcher 1.2.1 treats any positive date as active. Its client accepts a uint.
    dave_club_until: (settings.daveClubEnabled ?? true) ? 0xffffffff : 0,
  };
};
