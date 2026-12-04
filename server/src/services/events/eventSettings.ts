import type { ScheduledKrallenRules } from "../../config/KrallenConfig.js";
import { postgres } from "../../server.js";

export interface EventSettings {
  revision: number;
  krallenEnabled: boolean;
  krallenStartAt: number;
  schedule: ScheduledKrallenRules[];
}

export const getEventSettings = async () => {
  const [settings] = await postgres.em.getConnection().execute<EventSettings[]>(`
    SELECT revision, krallen_enabled AS "krallenEnabled", krallen_start_at::float8 AS "krallenStartAt",
      krallen_schedule AS schedule
    FROM bym.launcher_event_settings WHERE singleton
  `);
  if (!settings) throw new Error("The launcher event settings row is missing.");
  return settings;
};
