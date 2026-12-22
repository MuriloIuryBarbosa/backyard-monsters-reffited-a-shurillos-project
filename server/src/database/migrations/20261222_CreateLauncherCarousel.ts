import { Migration } from "@mikro-orm/migrations";

export class CreateLauncherCarousel extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE bym.launcher_carousel (
        slot smallint PRIMARY KEY CHECK (slot BETWEEN 1 AND 5),
        active boolean NOT NULL DEFAULT false,
        title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 90),
        subtitle text NOT NULL DEFAULT '' CHECK (char_length(subtitle) <= 300),
        link_url text NOT NULL DEFAULT '' CHECK (char_length(link_url) <= 2048),
        link_text text NOT NULL DEFAULT '' CHECK (char_length(link_text) <= 32),
        image_base64 text CHECK (char_length(image_base64) <= 800000),
        revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
        updated_by integer,
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        CHECK (NOT active OR char_length(trim(title)) > 0)
      );
      INSERT INTO bym.launcher_carousel (slot, active, title, subtitle) VALUES
        (1, true, 'Quintal dos Monstros', 'Construa seu quintal e defenda seu território.'),
        (2, false, '', ''), (3, false, '', ''), (4, false, '', ''), (5, false, '', '');
    `);
  }
}
