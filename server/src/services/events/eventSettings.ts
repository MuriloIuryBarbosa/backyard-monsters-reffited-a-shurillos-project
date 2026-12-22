import type { ScheduledKrallenRules } from "../../config/KrallenConfig.js";
import type { CalendarControls } from "../../config/EventCalendarConfig.js";
import { postgres } from "../../server.js";

export interface EventSettings {
  revision: number;
  krallenEnabled: boolean;
  krallenStartAt: number;
  schedule: ScheduledKrallenRules[];
  calendar?: CalendarControls;
  daveClubEnabled?: boolean;
  map3Enabled?: boolean;
}

export const getEventSettings = async () => {
  const [settings] = await postgres.em.getConnection().execute<EventSettings[]>(`
    SELECT revision, krallen_enabled AS "krallenEnabled", krallen_start_at::float8 AS "krallenStartAt",
      krallen_schedule AS schedule, event_calendar AS calendar, dave_club_enabled AS "daveClubEnabled",
      map3_enabled AS "map3Enabled"
    FROM bym.launcher_event_settings WHERE singleton
  `);
  if (!settings) throw new Error("The launcher event settings row is missing.");
  return settings;
};
