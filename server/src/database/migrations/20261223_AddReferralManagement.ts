import { Migration } from "@mikro-orm/migrations";

export class AddReferralManagement extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE bym.launcher_referral_settings (
        singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
        enabled boolean NOT NULL DEFAULT true,
        amount integer NOT NULL DEFAULT 5000 CHECK (amount > 0),
        revision integer NOT NULL DEFAULT 1,
        updated_by integer REFERENCES bym."user" (userid) ON DELETE SET NULL,
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
      INSERT INTO bym.launcher_referral_settings (singleton) VALUES (true);
      ALTER TABLE bym.launcher_referral_reward DROP CONSTRAINT launcher_referral_reward_rewarded_shiny_check;
      ALTER TABLE bym.launcher_referral_reward ADD CONSTRAINT launcher_referral_reward_nonnegative CHECK (rewarded_shiny >= 0);
      ALTER TABLE bym.launcher_referral_reward ADD COLUMN credited_at timestamptz;
      UPDATE bym.launcher_referral_reward SET credited_at = rewarded_at;
    `);
  }
}
