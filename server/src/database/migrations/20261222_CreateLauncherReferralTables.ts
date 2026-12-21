import { Migration } from "@mikro-orm/migrations";

export class CreateLauncherReferralTables extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE IF NOT EXISTS bym.launcher_referral_code (
        user_id integer PRIMARY KEY REFERENCES bym."user" (userid) ON DELETE CASCADE,
        code varchar(8) NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT launcher_referral_code_format CHECK (code ~ '^[A-Z0-9]{8}$')
      );

      CREATE TABLE IF NOT EXISTS bym.launcher_referral_reward (
        invitee_user_id integer PRIMARY KEY REFERENCES bym."user" (userid) ON DELETE CASCADE,
        inviter_user_id integer NOT NULL REFERENCES bym."user" (userid) ON DELETE CASCADE,
        referral_code varchar(8) NOT NULL,
        rewarded_shiny integer NOT NULL CHECK (rewarded_shiny > 0),
        rewarded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT launcher_referral_reward_code_format CHECK (referral_code ~ '^[A-Z0-9]{8}$')
      );

      CREATE INDEX IF NOT EXISTS launcher_referral_reward_inviter_idx
        ON bym.launcher_referral_reward (inviter_user_id, rewarded_at DESC);
    `);
  }
}
