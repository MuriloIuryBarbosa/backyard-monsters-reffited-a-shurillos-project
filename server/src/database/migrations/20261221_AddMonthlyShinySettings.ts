import { Migration } from "@mikro-orm/migrations";

export class AddMonthlyShinySettings extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE bym.shiny_monthly_settings (
        singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
        revision integer NOT NULL DEFAULT 1,
        grant_day integer NOT NULL DEFAULT 20 CHECK (grant_day BETWEEN 1 AND 31),
        amount integer NOT NULL DEFAULT 500 CHECK (amount > 0),
        active_days integer DEFAULT 30 CHECK (active_days BETWEEN 1 AND 365),
        updated_by integer,
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
      INSERT INTO bym.shiny_monthly_settings (singleton) VALUES (true);

      ALTER TABLE bym.shiny_distribution ALTER COLUMN actor_id DROP NOT NULL;
      ALTER TABLE bym.shiny_distribution ALTER COLUMN active_days DROP NOT NULL;
    `);
  }
}
