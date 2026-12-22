import z from "zod";
import { krallenRulesAt } from "../../config/KrallenConfig.js";
import { BaseType } from "../../enums/Base.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { postgres } from "../../server.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { getEventSettings } from "../events/eventSettings.js";
import { getRoundEnd, isKrallenOpen } from "../events/krallen/krallenRound.js";
import { GameEvent } from "../../enums/GameEvent.js";
import { calendarControl } from "../../config/EventCalendarConfig.js";
import { moderationCalendar } from "../events/calendar/calendarManagement.js";
import { getScheduledEvent } from "../events/calendar/eventCalendar.js";
import { mapAvailabilitySummary, setMap3Availability } from "../maproom/mapAvailability.js";

const maxScore = 2_147_483_647;
const unixTime = z.number().int().min(946684800).max(4_102_444_800);
const krallenRules = z.strictObject({
  minTownHall: z.number().int().min(1).max(10),
  mapRooms: z.array(z.union([z.literal(MapRoomVersion.V2), z.literal(MapRoomVersion.V3)])).min(1).max(2),
  award: z.number().int().min(1).max(maxScore - 1),
  upgrade: z.number().int().min(2).max(maxScore),
}).refine((rules) => rules.upgrade > rules.award && new Set(rules.mapRooms).size === rules.mapRooms.length);

const krallenSettingsSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  roundEnd: unixTime,
  krallenEnabled: z.boolean(),
  krallenStartAt: unixTime,
  rules: krallenRules,
});

export const updateEventSettingsSchema = z.union([
  krallenSettingsSchema,
  z.strictObject({ revision: z.number().int().nonnegative(), event: z.enum(GameEvent),
    enabled: z.boolean(), startAt: z.union([unixTime, z.literal("now"), z.null()]) }),
  z.strictObject({ revision: z.number().int().nonnegative(), event: z.literal("daveClub"), enabled: z.boolean() }),
  z.strictObject({ revision: z.number().int().nonnegative(), event: z.literal("map3"), enabled: z.boolean() }),
]);

const conflict = () => new ClientSafeError({
  status: Status.CONFLICT,
  message: "Os dados mudaram. Atualize o painel e tente novamente.",
  data: {},
});

export const moderationEvents = async () => {
  const now = getCurrentDateTime();
  const settings = await getEventSettings();
  const roundEnd = getRoundEnd(now);
  const currentRules = krallenRulesAt(settings.schedule, now);
  const pending = settings.schedule.find((entry) => entry.effectiveAt === roundEnd);
  const scores = await postgres.em.getConnection().execute<{ id: number; username: string; loot: number; wins: number }[]>(`
    SELECT u.userid AS id, u.username, CAST(s.krallen->>'loot' AS float8) AS loot,
      CASE WHEN jsonb_typeof(s.krallen->'wins') = 'number'
        THEN CAST(s.krallen->>'wins' AS integer) ELSE 0 END AS wins
    FROM bym.save s JOIN bym."user" u ON u.userid = s.userid
    WHERE s.type = ? AND u.archived_at IS NULL AND NOT u.banned
      AND s.krallen->>'roundEnd' = ? AND jsonb_typeof(s.krallen->'loot') = 'number'
    ORDER BY loot DESC, id LIMIT 25
  `, [BaseType.MAIN, roundEnd.toString()]);
  const { schedule: _schedule, calendar, ...publicSettings } = settings;
  return { settings: publicSettings, currentRules, pendingRules: pending?.rules ?? null,
    roundEnd, krallenOpen: isKrallenOpen(settings, now), scores, now,
    events: moderationCalendar(calendar ?? {}, now), mapAvailability: await mapAvailabilitySummary() };
};

export const updateModerationEventSettings = async (actor: number, input: z.infer<typeof updateEventSettingsSchema>) => {
  const settings = await getEventSettings();
  if (settings.revision !== input.revision) throw conflict();

  const now = getCurrentDateTime();
  if ("event" in input) {
    if (input.event === "map3") {
      await setMap3Availability(actor, input.revision, input.enabled);
      logger.info("Moderator {actor} updated Map Room 3 availability to {enabled}", { actor, enabled: input.enabled });
      return;
    }
    let result: { revision: number }[];
    if (input.event === "daveClub") {
      result = await postgres.em.getConnection().execute(`
        UPDATE bym.launcher_event_settings SET revision = revision + 1, dave_club_enabled = ?,
          updated_by = ?, updated_at = now() WHERE singleton AND revision = ? RETURNING revision
      `, [input.enabled, actor, input.revision]);
    } else {
      const previous = calendarControl(input.event, settings.calendar);
      const round = getScheduledEvent(input.event, now, settings.calendar);
      // Starting an already running edition keeps its identity and player progress.
      const startAt = input.startAt === "now" ? (round && round.start <= now && now < round.end ? round.start : now) : input.startAt;
      if (input.enabled && input.event === GameEvent.KING_OF_THE_HILL && startAt === null) {
        throw new ClientSafeError({ status: Status.BAD_REQUEST, message: "Informe o início manual do Rei da Colina.", data: {} });
      }
      if (startAt !== null && startAt < now && startAt !== previous.startAt && startAt !== round?.start) {
        throw new ClientSafeError({ status: Status.BAD_REQUEST, message: "Selecione uma data futura ou use Iniciar agora.", data: {} });
      }
      const calendar = { ...settings.calendar, [input.event]: { enabled: input.enabled, startAt } };
      result = await postgres.em.getConnection().execute(`
        UPDATE bym.launcher_event_settings SET revision = revision + 1, event_calendar = ?::jsonb,
          updated_by = ?, updated_at = now() WHERE singleton AND revision = ? RETURNING revision
      `, [JSON.stringify(calendar), actor, input.revision]);
    }
    if (!result.length) throw conflict();
    logger.info("Moderator {actor} updated {event} settings to revision {revision}", { actor, event: input.event, revision: result[0].revision });
    return;
  }
  const effectiveAt = getRoundEnd(now);
  if (effectiveAt !== input.roundEnd) throw conflict();
  const currentRules = krallenRulesAt(settings.schedule, now);
  const { minTownHall, award, upgrade, mapRooms } = input.rules;
  const rules = { minTownHall, award, upgrade, mapRooms: mapRooms.toSorted() };
  const changed = minTownHall !== currentRules.minTownHall || award !== currentRules.award ||
    upgrade !== currentRules.upgrade || rules.mapRooms.join() !== currentRules.mapRooms.join();
  // Past rounds retain their original rules, including for players who return after several rounds.
  const schedule = settings.schedule.filter((entry) => entry.effectiveAt <= now);
  if (changed) schedule.push({ effectiveAt, rules });

  const result = await postgres.em.getConnection().execute<{ revision: number }[]>(`
    UPDATE bym.launcher_event_settings
      SET revision = revision + 1, krallen_enabled = ?, krallen_start_at = ?, krallen_schedule = ?::jsonb,
        updated_by = ?, updated_at = now()
    WHERE singleton AND revision = ? RETURNING revision
  `, [input.krallenEnabled, input.krallenStartAt, JSON.stringify(schedule), actor, input.revision]);
  if (result.length === 0) throw conflict();
  logger.info("Moderator {actor} updated event settings to revision {revision}", { actor, revision: result[0].revision });
};
