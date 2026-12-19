import { Migration } from "@mikro-orm/migrations";

export class AddEventCalendarControls extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      ALTER TABLE bym.launcher_event_settings ADD COLUMN IF NOT EXISTS event_calendar jsonb NOT NULL DEFAULT '{}';
      UPDATE bym.launcher_event_settings SET dave_club_enabled = true WHERE singleton;
    `);
  }
}
