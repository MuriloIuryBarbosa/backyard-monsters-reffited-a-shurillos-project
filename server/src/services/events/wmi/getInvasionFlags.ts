import { getActiveInvasion } from "./getActiveInvasion.js";
import { setupInvasionEvent } from "./setupInvasionEvent.js";
import type { CalendarControls } from "../../../config/EventCalendarConfig.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";

/**
 * Gets the current invasion flags.
 * These flags are used to determine the state of Wild Monster Invasion events.
 */
export const getInvasionFlags = (controls: CalendarControls = {}, now = getCurrentDateTime()) => {
  const activeInvasion = getActiveInvasion(controls, now);
  const invasionPhases = setupInvasionEvent(activeInvasion, controls, now).phases;
  
  return { ...invasionPhases, activeInvasion };
};
