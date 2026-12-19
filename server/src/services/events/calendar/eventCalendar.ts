import {
  COUNTDOWN_DAYS,
  EVENT_CYCLE,
  calendarControl,
  EVENT_TIME_ZONE,
  EVENTS,
  POST_EVENT_DAYS,
  SLOT_START_DAY,
  type CalendarControls,
} from "../../../config/EventCalendarConfig.js";
import { HALLOWEEN_DAY, HALLOWEEN_MONTH } from "../../../config/HalloweenConfig.js";
import { EventSlot, GameEvent } from "../../../enums/GameEvent.js";
import { dateToEpoch, epochToDate } from "../../../utils/epochDate.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";

const SECONDS_PER_DAY = 86400;

const DAYS_PER_WEEK = 7;

const SLOTS = [EventSlot.A, EventSlot.B];

export interface ScheduledEvent {
  event: GameEvent;
  countdown: number;
  start: number;
  end: number;
}

/**
 * Builds a scheduled event from its start time.
 *
 * @param {GameEvent} event - The event
 * @param {number} start - When it starts
 * @returns {ScheduledEvent} The event, with its countdown and end
 */
const toScheduledEvent = (event: GameEvent, start: number): ScheduledEvent => {
  const { countdownDays = COUNTDOWN_DAYS, runDays } = EVENTS[event];

  return {
    event,
    countdown: start - countdownDays * SECONDS_PER_DAY,
    start,
    end: start + runDays * SECONDS_PER_DAY,
  };
};

/**
 * Lists what the calendar holds from last month to one full cycle ahead, which is
 * always enough to contain the current and the next date of every event.
 *
 * @param {number} now - The current time
 * @returns {ScheduledEvent[]} The scheduled events, in date order
 */
const getEventSchedule = (now: number): ScheduledEvent[] => {
  const thisMonth = epochToDate(now, EVENT_TIME_ZONE).toPlainYearMonth();
  
  const schedule: ScheduledEvent[] = [];

  for (let offset = -1; offset <= EVENT_CYCLE.length; offset++) {
    const month = thisMonth.add({ months: offset });
    const monthIndex = month.year * 12 + month.month - 1;
    const cycleMonth = EVENT_CYCLE[monthIndex % EVENT_CYCLE.length]!;

    for (const slot of SLOTS) {
      const startDate = month.toPlainDate({ day: SLOT_START_DAY[slot] });
      const start = dateToEpoch(startDate, EVENT_TIME_ZONE);

      for (const event of cycleMonth[slot]) schedule.push(toScheduledEvent(event, start));
    }
  }

  return schedule;
};

/**
 * Gets the round of a weekly event that is counting down or running. Rounds start
 * every Monday at midnight; once this week's round has ended, the next one is returned.
 *
 * @param {GameEvent} event - The weekly event
 * @param {number} now - The current time
 * @returns {ScheduledEvent} The round
 */
const getWeeklyRound = (event: GameEvent, now: number): ScheduledEvent => {
  const instant = Temporal.Instant.fromEpochMilliseconds(now * 1000);
  const today = instant.toZonedDateTimeISO(EVENT_TIME_ZONE).toPlainDate();
  const monday = today.subtract({ days: today.dayOfWeek - 1 });

  const start = monday.toZonedDateTime(EVENT_TIME_ZONE).epochMilliseconds / 1000;
  const thisWeek = toScheduledEvent(event, start);

  if (thisWeek.end > now) return thisWeek;

  return toScheduledEvent(event, start + DAYS_PER_WEEK * SECONDS_PER_DAY);
};

/**
 * Gets the scheduled event that is under way, or the next one if none is.
 *
 * A manual date replaces the calendar for its own event. Disabling an event
 * pauses it until a moderator enables it again.
 *
 * @param {GameEvent} event - The event
 * @param {number} now - The current time
 * @returns {ScheduledEvent | null} The scheduled event, or null when the event is switched off or hidden
 */
export const getScheduledEvent = (event: GameEvent, now = getCurrentDateTime(), controls: CalendarControls = {}): ScheduledEvent | null => {
  const { enabled, startAt } = calendarControl(event, controls);
  if (!enabled) return null;
  if (startAt !== null) return toScheduledEvent(event, startAt);

  if (EVENTS[event].weekly) return getWeeklyRound(event, now);

  if (event === GameEvent.HALLOWEEN) {
    const date = epochToDate(now, EVENT_TIME_ZONE).with({ month: HALLOWEEN_MONTH, day: HALLOWEEN_DAY });
    const thisYear = toScheduledEvent(event, dateToEpoch(date, EVENT_TIME_ZONE));
    return thisYear.end > now ? thisYear : toScheduledEvent(event, dateToEpoch(date.add({ years: 1 }), EVENT_TIME_ZONE));
  }

  const schedule = getEventSchedule(now);

  return schedule.find((scheduled) => scheduled.event === event && scheduled.end > now) ?? null;
};

/**
 * Lists the events players can currently see: counting down, running, or, for the
 * replayable events, showing their closing message.
 *
 * @param {number} now - The current time
 * @returns {ScheduledEvent[]} The active events
 */
export const getActiveEvents = (now = getCurrentDateTime(), controls: CalendarControls = {}): ScheduledEvent[] => {
  const active: ScheduledEvent[] = [];

  for (const event of Object.values(GameEvent)) {
    const { replayableId, closingDays = POST_EVENT_DAYS } = EVENTS[event];

    const isReplayable = replayableId !== undefined;
    const closing = isReplayable ? closingDays * SECONDS_PER_DAY : 0;

    const scheduled = getScheduledEvent(event, now - closing, controls);

    if (!scheduled) continue;

    const isAnnounced = scheduled.countdown <= now;
    const isOver = now >= scheduled.end + closing;

    if (isAnnounced && !isOver) active.push(scheduled);
  }

  return active;
};

/**
 * Finds the active replayable event the client is asking about.
 *
 * @param {number} replayableId - The id the client knows the event by
 * @param {number} now - The current time
 * @returns {ScheduledEvent | null} The scheduled event, or null when it is not active
 */
export const getActiveReplayableEvent = (replayableId: number, now = getCurrentDateTime(), controls: CalendarControls = {}): ScheduledEvent | null => {
  const activeEvents = getActiveEvents(now, controls);

  return activeEvents.find(({ event }) => EVENTS[event].replayableId === replayableId) ?? null;
};
