import { Migration } from "@mikro-orm/migrations";

export class CreateBrowserSavedAccounts extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE bym.browser_saved_account (
        device_hash varchar(64) NOT NULL CHECK (device_hash ~ '^[a-f0-9]{64}$'),
        user_id integer NOT NULL REFERENCES bym."user" (userid) ON DELETE CASCADE,
        session_version integer NOT NULL,
        expires_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        PRIMARY KEY (device_hash, user_id)
      );
      CREATE INDEX browser_saved_account_expires ON bym.browser_saved_account (expires_at);
    `);
  }
}
