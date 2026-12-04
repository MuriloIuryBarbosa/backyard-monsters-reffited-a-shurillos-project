import { Migration } from "@mikro-orm/migrations";

export class AddLauncherEventManagement extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      ALTER TABLE bym."user" ADD COLUMN IF NOT EXISTS dave_club_until timestamptz;

      CREATE TABLE IF NOT EXISTS bym.launcher_event_settings (
        singleton boolean PRIMARY KEY CHECK (singleton),
        revision integer NOT NULL DEFAULT 0,
        krallen_enabled boolean NOT NULL DEFAULT true,
        krallen_start_at bigint NOT NULL DEFAULT 1792774800,
        krallen_schedule jsonb NOT NULL DEFAULT '[]',
        dave_club_enabled boolean NOT NULL DEFAULT false,
        dave_club_days integer NOT NULL DEFAULT 30 CHECK (dave_club_days BETWEEN 1 AND 365),
        updated_by integer,
        updated_at timestamptz
      );

      INSERT INTO bym.launcher_event_settings (singleton) VALUES (true)
      ON CONFLICT DO NOTHING;
    `);
  }
}
