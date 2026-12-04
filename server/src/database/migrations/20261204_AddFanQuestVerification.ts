import { Migration } from "@mikro-orm/migrations";

export class AddFanQuestVerification extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE bym.fan_quest_verification (
        user_id integer PRIMARY KEY REFERENCES bym."user" (userid) ON DELETE CASCADE,
        handle varchar(24) NOT NULL,
        code uuid NOT NULL,
        requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        verified_at timestamptz,
        verified_by integer REFERENCES bym."user" (userid) ON DELETE SET NULL
      );
      CREATE UNIQUE INDEX fan_quest_verified_handle ON bym.fan_quest_verification (handle)
        WHERE verified_at IS NOT NULL;
      CREATE INDEX fan_quest_pending ON bym.fan_quest_verification (requested_at, user_id)
        WHERE verified_at IS NULL;
    `);
  }
}
