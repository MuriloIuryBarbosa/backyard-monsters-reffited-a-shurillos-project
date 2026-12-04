import { Migration } from "@mikro-orm/migrations";

export class AddShinyDistributions extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE bym.shiny_signup_promotion (
        id uuid PRIMARY KEY,
        revision integer NOT NULL DEFAULT 1,
        starts_at timestamptz NOT NULL,
        ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
        starting_balance integer NOT NULL CHECK (starting_balance > 0),
        account_limit integer CHECK (account_limit > 0),
        awarded_count integer NOT NULL DEFAULT 0 CHECK (awarded_count >= 0),
        updated_by integer NOT NULL,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        stopped_at timestamptz,
        CHECK (account_limit IS NULL OR awarded_count <= account_limit)
      );
      CREATE UNIQUE INDEX shiny_one_signup_promotion
        ON bym.shiny_signup_promotion ((true)) WHERE stopped_at IS NULL;

      CREATE TABLE bym.shiny_signup_award (
        player_id integer PRIMARY KEY,
        promotion_id uuid NOT NULL REFERENCES bym.shiny_signup_promotion(id),
        starting_balance integer NOT NULL CHECK (starting_balance > 0),
        awarded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        claimed_at timestamptz
      );

      CREATE TABLE bym.shiny_distribution (
        id uuid PRIMARY KEY,
        actor_id integer NOT NULL,
        event_name text NOT NULL,
        amount integer NOT NULL CHECK (amount > 0),
        active_days integer NOT NULL CHECK (active_days BETWEEN 1 AND 365),
        eligible integer NOT NULL DEFAULT 0,
        applied integer,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        expires_at timestamptz NOT NULL DEFAULT (clock_timestamp() + interval '15 minutes'),
        applied_at timestamptz
      );

      CREATE TABLE bym.shiny_distribution_recipient (
        distribution_id uuid NOT NULL REFERENCES bym.shiny_distribution(id) ON DELETE CASCADE,
        player_id integer NOT NULL,
        save_id integer NOT NULL,
        balance_after integer,
        PRIMARY KEY (distribution_id, player_id)
      );
    `);
  }
}
