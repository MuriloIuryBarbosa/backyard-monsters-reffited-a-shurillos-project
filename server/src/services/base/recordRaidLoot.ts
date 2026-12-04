import type { Save } from "../../database/models/save.model.js";
import { BaseType } from "../../enums/Base.js";
import { permissionErr } from "../../errors/errors.js";
import type { LootReport } from "../../schemas/LootReportSchema.js";
import type { PostgresEM } from "../../types/PostgresEM.js";
import { RESOURCE_KEYS } from "./updateResources.js";

type RaidLoot = {
  logId: number;
  yardId: number;
  attackId: number;
  attackerId: number;
  defenderId: number;
  type: string;
  amounts: number[];
};

/** Capture the server's attack identity before a final save clears it or an outpost changes owners. */
export function raidLootForSave(yard: Save, attackerId: number, attackId?: string, report?: LootReport): RaidLoot | undefined {
  if (!yard.active_attack_log || !yard.attackid || yard.saveuserid === attackerId || !report ||
      attackId !== String(yard.attackid) || report.isInferno !== (yard.type === BaseType.INFERNO)) return;
  if (yard.type !== BaseType.MAIN && yard.type !== BaseType.OUTPOST && yard.type !== BaseType.INFERNO) return;

  const amounts = RESOURCE_KEYS.map(key => {
    const amount = report[key];
    return Number.isFinite(amount) && amount > 0 && amount <= 2_147_483_647 ? Math.floor(amount) : 0;
  });
  if (!amounts.some(Boolean)) return;

  return { logId: yard.active_attack_log.id, yardId: yard.basesaveid, attackId: yard.attackid,
    attackerId, defenderId: yard.saveuserid, type: yard.type, amounts };
}

export async function flushWithRaidLoot(em: PostgresEM, raid?: RaidLoot) {
  if (!raid) return em.flush();

  await em.transactional(async tx => {
    // Per-resource maxima keep repeated and out-of-order attack saves from counting the same loot twice.
    const [updated] = await tx.execute<{ id: number }[]>(`
      WITH verified AS MATERIALIZED (
        SELECT l.id,
          GREATEST(COALESCE((l.loot->>'r1')::bigint, 0), ?::bigint) AS r1,
          GREATEST(COALESCE((l.loot->>'r2')::bigint, 0), ?::bigint) AS r2,
          GREATEST(COALESCE((l.loot->>'r3')::bigint, 0), ?::bigint) AS r3,
          GREATEST(COALESCE((l.loot->>'r4')::bigint, 0), ?::bigint) AS r4
        FROM bym.save s JOIN bym.attack_logs l ON l.id = s.active_attack_log_id
        WHERE s.basesaveid = ? AND s.attackid = ? AND s.saveuserid = ? AND s.type = ?
          AND l.id = ? AND l.attacker_userid = ? AND l.defender_userid = s.saveuserid AND l.type = s.type
        FOR UPDATE OF s, l
      )
      UPDATE bym.attack_logs l
      SET loot = jsonb_build_object('r1', v.r1, 'r2', v.r2, 'r3', v.r3, 'r4', v.r4),
        pvp_loot_total = v.r1 + v.r2 + v.r3 + v.r4
      FROM verified v WHERE l.id = v.id RETURNING l.id
    `, [...raid.amounts, raid.yardId, raid.attackId, raid.defenderId, raid.type, raid.logId, raid.attackerId]);
    if (!updated) throw permissionErr();
    await tx.flush();
  });
}
