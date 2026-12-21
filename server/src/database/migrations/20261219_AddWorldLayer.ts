import { Migration } from "@mikro-orm/migrations";

export class AddWorldLayer extends Migration {
  async up(): Promise<void> {
    this.addSql(`ALTER TABLE bym.world ADD COLUMN IF NOT EXISTS layer text NOT NULL DEFAULT 'surface'
      CHECK (layer IN ('surface', 'inferno'));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS idx_world_layer_map_version ON bym.world (layer, map_version);`);
  }
}
