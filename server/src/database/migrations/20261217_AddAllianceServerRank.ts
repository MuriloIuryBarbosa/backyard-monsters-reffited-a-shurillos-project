import { Migration } from "@mikro-orm/migrations";

export class AddAllianceServerRank extends Migration {
  async up(): Promise<void> {
    await this.execute(`
      CREATE OR REPLACE VIEW bym.alliance_stats AS
      SELECT
        alliance_id,
        member_count,
        empire_points,
        rank() over (PARTITION BY world_id ORDER BY empire_points DESC)::int AS world_rank,
        rank() over (PARTITION BY map_version ORDER BY empire_points DESC)::int AS global_rank,
        rank() over (ORDER BY empire_points DESC)::int AS server_rank
      FROM (
        SELECT
          a.id AS alliance_id,
          a.world_id,
          a.map_version,
          count(u.userid)::int AS member_count,
          coalesce(sum(s.points::numeric + s.basevalue::numeric), 0)::bigint AS empire_points
        FROM bym.alliance a
        LEFT JOIN bym."user" u ON u.alliance_id = a.id
        LEFT JOIN bym.save s ON u.save_basesaveid = s.basesaveid AND s.type = 'main'
        GROUP BY a.id, a.world_id, a.map_version
      ) totals
    `);
  }
}
