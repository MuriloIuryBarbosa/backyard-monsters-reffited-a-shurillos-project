import type { PostgresEM } from "../../types/PostgresEM.js";

export const maxShinyBalance = 2_147_483_647;

export type ShinyDistribution = {
  id: string; actorId: number | null; eventName: string; amount: number; activeDays: number;
  eligible: number; applied: number | null; expiresAt: number; appliedAt: number | null;
};

export const distributionColumns = `id, actor_id AS "actorId", event_name AS "eventName", amount,
  coalesce(active_days, 0) AS "activeDays", eligible, applied, floor(extract(epoch FROM expires_at))::float8 AS "expiresAt",
  floor(extract(epoch FROM applied_at))::float8 AS "appliedAt"`;

export const eligibleYard = `s.type = 'main' AND s.saveuserid = u.userid
  AND u.archived_at IS NULL AND NOT u.banned AND NOT u.shiny_locked`;

export async function creditShinyDistribution(em: PostgresEM, id: string, amount: number) {
  const [completed] = await em.execute<ShinyDistribution[]>(`
    WITH targets AS MATERIALIZED (
      SELECT r.player_id, s.basesaveid AS save_id FROM bym.shiny_distribution_recipient r
      JOIN bym."user" u ON u.userid = r.player_id AND u.save_basesaveid = r.save_id
      JOIN bym.save s ON s.basesaveid = r.save_id
      WHERE r.distribution_id = ? AND ${eligibleYard} AND s.credits <= ? - ?
      ORDER BY s.basesaveid FOR UPDATE OF s
    ), credited AS (
      UPDATE bym.save s SET credits = s.credits + ? FROM targets
      WHERE s.basesaveid = targets.save_id RETURNING targets.player_id, s.credits
    ), audited AS (
      UPDATE bym.shiny_distribution_recipient r SET balance_after = credited.credits FROM credited
      WHERE r.distribution_id = ? AND r.player_id = credited.player_id RETURNING 1
    )
    UPDATE bym.shiny_distribution SET applied = (SELECT count(*)::int FROM audited), applied_at = clock_timestamp()
    WHERE id = ? RETURNING ${distributionColumns}
  `, [id, maxShinyBalance, amount, amount, id, id]);
  return completed;
}
