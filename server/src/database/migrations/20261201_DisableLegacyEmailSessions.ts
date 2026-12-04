import { Migration } from "@mikro-orm/migrations";

export class DisableLegacyEmailSessions extends Migration {
  async up(): Promise<void> {
    await this.execute(`
      ALTER TABLE bym."user"
      ADD COLUMN IF NOT EXISTS legacy_email_sessions_disabled BOOLEAN NOT NULL DEFAULT FALSE
    `);
  }
}
