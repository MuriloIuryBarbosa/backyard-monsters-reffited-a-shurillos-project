import { Migration } from "@mikro-orm/migrations";

export class PersistLauncherNews extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE bym.launcher_news (
        id uuid PRIMARY KEY,
        title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
        body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
        revision integer NOT NULL DEFAULT 1,
        created_by integer NOT NULL,
        updated_by integer NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        published_at timestamptz
      );
      CREATE INDEX launcher_news_feed ON bym.launcher_news (published_at DESC, id DESC)
        WHERE published_at IS NOT NULL;
      CREATE INDEX launcher_news_moderation ON bym.launcher_news (updated_at DESC, id DESC);
    `);
  }
}
