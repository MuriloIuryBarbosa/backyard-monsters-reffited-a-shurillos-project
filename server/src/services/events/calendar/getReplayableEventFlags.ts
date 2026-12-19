import { EVENTS, type CalendarControls } from "../../../config/EventCalendarConfig.js";
import { getActiveEvents } from "./eventCalendar.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";

/**
 * Gets the flags for the replayable events.
 *
 * activeevents lists the replayable events the calendar has running, each with the id
 * the client knows it by and its start time. The client shows the one the player qualifies for.
 *
 * ers stays off: it lets the client schedule events for itself, which the calendar replaces.
 */
export const getReplayableEventFlags = (controls: CalendarControls = {}, now = getCurrentDateTime()) => {
  const activeevents = getActiveEvents(now, controls)
    .filter(({ event }) => EVENTS[event].replayableId)
    .map(({ event, start }) => ({ id: EVENTS[event].replayableId, start }));

  return { ers: 0, activeevents };
};
