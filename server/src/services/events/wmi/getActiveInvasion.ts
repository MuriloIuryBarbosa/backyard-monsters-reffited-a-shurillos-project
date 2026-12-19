import { Invasion } from "../../../enums/Invasion.js";
import { GameEvent } from "../../../enums/GameEvent.js";
import { getScheduledEvent } from "../calendar/eventCalendar.js";
import { calendarControl, type CalendarControls } from "../../../config/EventCalendarConfig.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";

/** Only one invasion appears to players. Prefer a running invasion, then an
 * announced invasion, then the next date. Manual dates win within each phase.
 */
export const getActiveInvasion = (controls: CalendarControls = {}, now = getCurrentDateTime()): Invasion => {
  const candidates = [GameEvent.WMI1, GameEvent.WMI2].flatMap(event => {
    const scheduled = getScheduledEvent(event, now, controls);
    if (!scheduled || scheduled.end <= now) return [];
    const phase = scheduled.start <= now ? 2 : scheduled.countdown <= now ? 1 : 0;
    const manual = Number(calendarControl(event, controls).startAt !== null);
    return [{ event, scheduled, phase, manual }];
  });
  candidates.sort((a, b) => b.phase - a.phase || b.manual - a.manual || a.scheduled.start - b.scheduled.start);
  return candidates[0]?.event === GameEvent.WMI2 ? Invasion.WMI2 : Invasion.WMI1;
};
