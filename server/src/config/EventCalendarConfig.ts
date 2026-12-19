import { EventSlot, GameEvent } from "../enums/GameEvent.js";
import { HALLOWEEN_RUN_DAYS } from "./HalloweenConfig.js";

export interface EventDefinition {
  runDays: number;
  enabled: boolean;
  replayableId?: number;
  maxScore?: number;
  copyBaseScore?: number;
  clientScored?: boolean;
  weekly?: boolean;
  countdownDays?: number;
  closingDays?: number;
}

export const EVENT_TIME_ZONE = "UTC";

export const COUNTDOWN_DAYS = 7;

export const POST_EVENT_DAYS = 2;

/**
 * Initial manual start dates, retained for existing installations. Moderation
 * settings can replace or clear each date independently.
 */
export const EVENT_START_OVERRIDES: Record<GameEvent, number> = {
  [GameEvent.WMI1]: 0,
  [GameEvent.WMI2]: 1794657600,
  [GameEvent.MONSTER_MADNESS]: 0,
  [GameEvent.BRUKKARG_WAR]: 0,
  [GameEvent.CREATURE_CARNAGE]: 0,
  [GameEvent.MONSTER_BLITZKRIEG]: 0,
  [GameEvent.KING_OF_THE_HILL]: 0,
  [GameEvent.HELL_RAISERS]: 0,
  [GameEvent.HALLOWEEN]: 0,
};

/** The day of the month on which the event of each slot starts. */
export const SLOT_START_DAY: Record<EventSlot, number> = {
  [EventSlot.A]: 10,
  [EventSlot.B]: 24,
};


export const EVENTS: Record<GameEvent, EventDefinition> = {
  [GameEvent.WMI1]: { 
    runDays: 7, 
    enabled: true 
  },
  [GameEvent.WMI2]: { 
    runDays: 7, 
    enabled: true 
  },
  [GameEvent.MONSTER_MADNESS]: {
    replayableId: 6,
    maxScore: 160_125_000,
    runDays: 4,
    enabled: false,
  },
  [GameEvent.BRUKKARG_WAR]: {
    replayableId: 5,
    maxScore: 5025,
    copyBaseScore: 4024,
    clientScored: true,
    runDays: 5,
    enabled: true,
  },
  [GameEvent.CREATURE_CARNAGE]: {
    replayableId: 1,
    maxScore: 10,
    clientScored: true,
    weekly: true,
    countdownDays: 1,
    closingDays: 0,
    runDays: 6,
    enabled: true,
  },
  [GameEvent.MONSTER_BLITZKRIEG]: {
    replayableId: 2,
    maxScore: 10,
    clientScored: true,
    weekly: true,
    countdownDays: 1,
    closingDays: 0,
    runDays: 6,
    enabled: true,
  },
  [GameEvent.KING_OF_THE_HILL]: {
    replayableId: 4,
    clientScored: true,
    runDays: 7,
    enabled: false,
  },
  [GameEvent.HELL_RAISERS]: {
    replayableId: 7,
    runDays: 4,
    enabled: false,
  },
  [GameEvent.HALLOWEEN]: {
    runDays: HALLOWEEN_RUN_DAYS,
    enabled: true,
    countdownDays: 0,
  },
};

export interface CalendarEventControl {
  enabled: boolean;
  startAt: number | null;
}

export type CalendarControls = Partial<Record<GameEvent, CalendarEventControl>>;

export const calendarControl = (event: GameEvent, controls: CalendarControls = {}): CalendarEventControl =>
  controls[event] ?? { enabled: EVENTS[event].enabled, startAt: EVENT_START_OVERRIDES[event] || null };

/**
 * The event calendar: one entry per month, repeating. An event open to every
 * player has its slot to itself. Events that share a slot are for separate players
 * (by Town Hall level or Map Room); the client shows each player the one they
 * qualify for, and never more than one. Weekly events are not on the calendar.
 */
export const EVENT_CYCLE: Record<EventSlot, GameEvent[]>[] = [
  {
    [EventSlot.A]: [GameEvent.WMI1],
    [EventSlot.B]: [GameEvent.BRUKKARG_WAR],
  },
  {
    [EventSlot.A]: [GameEvent.HELL_RAISERS],
    [EventSlot.B]: [GameEvent.MONSTER_MADNESS],
  },
  {
    [EventSlot.A]: [GameEvent.WMI2],
    [EventSlot.B]: [GameEvent.BRUKKARG_WAR],
  },
  {
    [EventSlot.A]: [GameEvent.HELL_RAISERS],
    [EventSlot.B]: [GameEvent.MONSTER_MADNESS],
  },
];
