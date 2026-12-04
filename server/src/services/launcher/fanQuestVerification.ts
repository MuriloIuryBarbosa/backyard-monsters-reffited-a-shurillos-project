import { UniqueConstraintViolationException } from "@mikro-orm/core";
import z from "zod";
import { ServerRole } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { postgres } from "../../server.js";
import { FAN_QUEST_REWARD, hasCompletedFanQuest, VERIFIED_TIKTOK_FAN } from "../base/fanQuest.js";

export const fanQuestRequestSchema = z.strictObject({
  handle: z.string().trim().toLowerCase()
    .transform((handle) => handle.replace(/^@/, ""))
    .pipe(z.string().regex(/^[a-z0-9_.]{2,24}(?<!\.)$/)),
});
export const fanQuestApprovalSchema = z.strictObject({ code: z.string().trim().toLowerCase().pipe(z.uuid()) });
const pageSize = 25;

type Ticket = { handle: string; code: string; verified: boolean };
const ticketFields = "handle, code, verified_at IS NOT NULL AS verified";
const fail = (status: Status, message: string): never => {
  throw new ClientSafeError({ status, message, data: {} });
};

export async function fanQuestStatus(userId: number) {
  const [row] = await postgres.em.execute<(Ticket & {
    fan: number; quests: Record<string, unknown> | null; storedata: Record<string, unknown> | null;
  })[]>(`
    SELECT f.handle, f.code, f.verified_at IS NOT NULL AS verified, s.fan, s.quests, s.storedata
    FROM bym."user" u
    LEFT JOIN bym."save" s ON s.basesaveid = u.save_basesaveid
    LEFT JOIN bym.fan_quest_verification f ON f.user_id = u.userid
    WHERE u.userid = ?`, [userId]);
  const completed = row?.verified || hasCompletedFanQuest(row);
  return { status: completed ? "completed" : row?.code ? "pending" : "available",
    handle: row?.handle ?? null, code: completed ? null : row?.code ?? null };
}

export async function requestFanQuest(userId: number, handle: string) {
  if ((await fanQuestStatus(userId)).status !== "completed") {
    await postgres.em.execute(`INSERT INTO bym.fan_quest_verification (user_id, handle, code)
      VALUES (?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET handle = excluded.handle, code = excluded.code, requested_at = clock_timestamp()
      WHERE fan_quest_verification.verified_at IS NULL AND fan_quest_verification.handle <> excluded.handle`,
    [userId, handle, crypto.randomUUID()]);
  }
  return fanQuestStatus(userId);
}

export async function pendingFanQuests(page: number) {
  const rows = await postgres.em.execute<{ id: number; player: string; handle: string }[]>(`
    SELECT f.user_id AS id, u.username AS player, f.handle
    FROM bym.fan_quest_verification f JOIN bym."user" u ON u.userid = f.user_id
    WHERE f.verified_at IS NULL AND NOT u.banned AND u.archived_at IS NULL
    ORDER BY f.requested_at, f.user_id LIMIT ? OFFSET ?`, [pageSize + 1, (page - 1) * pageSize]);
  return { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}

export async function approveFanQuest(actor: number, userId: number, code: string) {
  try {
    await postgres.em.transactional(async (em) => {
      const [moderator] = await em.execute(`SELECT userid FROM bym."user"
        WHERE userid = ? AND server_role = ? AND NOT banned AND archived_at IS NULL FOR SHARE`, [actor, ServerRole.MODERATOR]);
      if (!moderator) fail(Status.FORBIDDEN, "Esta função é exclusiva da moderação.");

      const [ticket] = await em.execute<Ticket[]>(`SELECT ${ticketFields} FROM bym.fan_quest_verification
        WHERE user_id = ? AND code = ? FOR UPDATE`, [userId, code]);
      if (!ticket) fail(Status.NOT_FOUND, "O código não corresponde à solicitação selecionada.");
      if (ticket.verified) return;

      const [yard] = await em.execute<{ basesaveid: number; fan: number; quests: Record<string, unknown> | null;
        storedata: Record<string, unknown> | null; credits: number }[]>(`
        SELECT s.basesaveid, s.fan, s.quests, s.storedata, s.credits
        FROM bym."user" u JOIN bym."save" s ON s.basesaveid = u.save_basesaveid
        WHERE u.userid = ? AND NOT u.banned AND u.archived_at IS NULL AND s.type = ?
        FOR UPDATE OF s`, [userId, BaseType.MAIN]);
      if (!yard) fail(Status.CONFLICT, "O jogador precisa abrir seu quintal principal antes da aprovação.");
      const bonus = hasCompletedFanQuest(yard) ? 0 : FAN_QUEST_REWARD;
      if (yard.credits > 2_147_483_647 - bonus) fail(Status.CONFLICT, "O saldo do jogador atingiu o limite de Shiny.");
      await em.execute(`UPDATE bym.fan_quest_verification SET verified_at = clock_timestamp(), verified_by = ? WHERE user_id = ?`,
        [actor, userId]);
      await em.execute(`UPDATE bym."save"
        SET fan = ?, credits = credits + ?, quests = (CASE WHEN jsonb_typeof(quests) = 'object' THEN quests ELSE '{}'::jsonb END) || '{"FAN":2}'::jsonb
        WHERE basesaveid = ?`, [VERIFIED_TIKTOK_FAN, bonus, yard.basesaveid]);
    });
  } catch (error) {
    if (error instanceof UniqueConstraintViolationException) fail(Status.CONFLICT, "Este perfil do TikTok já confirmou a missão em outra conta.");
    throw error;
  }
}
