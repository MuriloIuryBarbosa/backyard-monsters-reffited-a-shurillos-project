import { Migration } from "@mikro-orm/migrations";

export class AddMapRoomSuspension extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      ALTER TABLE bym.launcher_event_settings ADD COLUMN map3_enabled boolean NOT NULL DEFAULT true;
      ALTER TABLE bym.world_map_cell ADD COLUMN suspended boolean NOT NULL DEFAULT false;
      ALTER TABLE bym.save ADD COLUMN suspended boolean NOT NULL DEFAULT false;
      CREATE TABLE bym.map_parked_yard (
        user_id integer NOT NULL REFERENCES bym."user" (userid) ON DELETE CASCADE,
        map_version smallint NOT NULL CHECK (map_version IN (2, 3)),
        world_id text NOT NULL REFERENCES bym.world (uuid) ON DELETE RESTRICT,
        home_cell_id integer NOT NULL REFERENCES bym.world_map_cell (cellid) ON DELETE RESTRICT,
        alliance_id integer REFERENCES bym.alliance (id) ON DELETE RESTRICT,
        alliance_role text,
        state jsonb NOT NULL,
        parked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        PRIMARY KEY (user_id, map_version)
      );
      CREATE INDEX map_parked_yard_alliance_idx ON bym.map_parked_yard (alliance_id) WHERE alliance_id IS NOT NULL;
    `);
  }
}
