import { Migration } from "@mikro-orm/migrations";

export class RepairPlayerMapCoordinates extends Migration {
  async up(): Promise<void> {
    await this.execute(`
      WITH home_cells AS (
        SELECT s.basesaveid, c.cellid, c.world_id, c.map_version,
               jsonb_build_array(c.x::text, c.y::text) AS coordinates,
               count(*) OVER (PARTITION BY s.basesaveid) AS matching_cells
        FROM bym."user" u
        JOIN bym.save s ON s.basesaveid = u.save_basesaveid AND s.userid = u.userid
        JOIN bym.world_map_cell c ON c.baseid = s.baseid AND c.uid = u.userid
        JOIN bym.world w ON w.uuid = c.world_id AND w.map_version = c.map_version
        WHERE s.type = 'main' AND s.baseid <> '0' AND c.destroyed_at IS NULL
          AND ((c.map_version = 2 AND c.base_type = 2 AND c.terrain_height > 99
                AND c.x BETWEEN 0 AND 799 AND c.y BETWEEN 0 AND 799)
            OR (c.map_version = 3 AND c.base_type = 101
                AND c.x BETWEEN 0 AND 499 AND c.y BETWEEN 0 AND 499))
          AND (s.cell_cellid = c.cellid OR (s.cell_cellid IS NULL AND s.worldid = c.world_id
            AND s.mapversion IN (1, c.map_version) AND NOT EXISTS (
              SELECT 1 FROM bym.save other WHERE other.cell_cellid = c.cellid
            )))
          AND NOT EXISTS (
            SELECT 1 FROM bym.world_map_cell other
            WHERE other.world_id = c.world_id AND other.map_version = c.map_version
              AND other.x = c.x AND other.y = c.y AND other.cellid <> c.cellid
          )
      )
      UPDATE bym.save s
      SET cell_cellid = home.cellid, worldid = home.world_id, homebase = home.coordinates,
          mapversion = home.map_version, usemap = 1, mr2upgraded = s.mr2upgraded OR home.map_version = 2
      FROM home_cells home
      WHERE s.basesaveid = home.basesaveid AND home.matching_cells = 1
        AND (s.cell_cellid IS DISTINCT FROM home.cellid OR s.homebase IS DISTINCT FROM home.coordinates
          OR s.worldid IS DISTINCT FROM home.world_id OR s.mapversion <> home.map_version OR s.usemap <> 1
          OR (home.map_version = 2 AND NOT s.mr2upgraded))
    `);

    await this.execute(`
      WITH sizes AS (
        SELECT w.uuid, count(s.basesaveid)::int AS players
        FROM bym.world w
        LEFT JOIN bym.save s ON s.worldid = w.uuid AND s.mapversion = 2 AND s.type = 'main'
          AND EXISTS (SELECT 1 FROM bym."user" u WHERE u.save_basesaveid = s.basesaveid AND u.userid = s.userid)
        WHERE w.map_version = 2
        GROUP BY w.uuid
      )
      UPDATE bym.world w SET player_count = sizes.players
      FROM sizes WHERE w.uuid = sizes.uuid AND w.player_count <> sizes.players
    `);
  }
}
