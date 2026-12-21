import { randomBytes } from "node:crypto";
import { BaseType } from "../../enums/Base.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { postgres } from "../../server.js";
import type { PostgresEM } from "../../types/PostgresEM.js";

const CODE_LENGTH = 8;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_REGEX = /^[A-Z0-9]{8}$/;
const MAX_CREDITS = 2147483647;

export const REFERRAL_REWARD_SHINY = 5000;

type ReferralInviteStats = {
  invites: number;
  shinyEarned: number;
};

type ReferralInviter = {
  userId: number;
  saveId: number;
  credits: number;
};

const fail = (status: Status, message: string): never => {
  throw new ClientSafeError({ status, message, data: {} });
};

const normalizeReferralCode = (code: string) => code.trim().toUpperCase();

const generateReferralCode = () => {
  const random = randomBytes(CODE_LENGTH);
  let code = "";
  for (let index = 0; index < CODE_LENGTH; index++) {
    code += CODE_ALPHABET[random[index] % CODE_ALPHABET.length];
  }
  return code;
};

export async function ensureReferralCode(em: PostgresEM, userId: number): Promise<string> {
  const [existing] = await em.execute<{ code: string }[]>(
    `SELECT code FROM bym.launcher_referral_code WHERE user_id = ? FOR UPDATE`,
    [userId],
  );
  if (existing?.code) return existing.code;

  for (let attempts = 0; attempts < 8; attempts++) {
    const code = generateReferralCode();
    const [created] = await em.execute<{ code: string }[]>(
      `INSERT INTO bym.launcher_referral_code (user_id, code)
       VALUES (?, ?)
       ON CONFLICT DO NOTHING
       RETURNING code`,
      [userId, code],
    );
    if (created?.code) return created.code;

    const [raced] = await em.execute<{ code: string }[]>(
      `SELECT code FROM bym.launcher_referral_code WHERE user_id = ?`,
      [userId],
    );
    if (raced?.code) return raced.code;
  }

  return fail(Status.INTERNAL_SERVER_ERROR, "Nao foi possivel gerar o codigo de convite agora.");
}

export async function getReferralInvite(userId: number, origin: string) {
  return postgres.em.transactional(async (em) => {
    const code = await ensureReferralCode(em, userId);
    const [stats] = await em.execute<ReferralInviteStats[]>(`
      SELECT count(*)::int AS invites, coalesce(sum(rewarded_shiny), 0)::int AS "shinyEarned"
      FROM bym.launcher_referral_reward
      WHERE inviter_user_id = ?`, [userId]);

    const baseOrigin = origin.replace(/\/$/, "");
    return {
      code,
      reward: REFERRAL_REWARD_SHINY,
      invites: stats?.invites ?? 0,
      shinyEarned: stats?.shinyEarned ?? 0,
      inviteLink: `${baseOrigin}/painel/?convite=${code}#cadastro`,
    };
  });
}

export async function applyReferralReward(em: PostgresEM, inviteeUserId: number, rawCode: string) {
  const code = normalizeReferralCode(rawCode);
  if (!CODE_REGEX.test(code)) {
    fail(Status.BAD_REQUEST, "O codigo de convite informado e invalido.");
  }

  const [inviter] = await em.execute<ReferralInviter[]>(`
    SELECT u.userid AS "userId", s.basesaveid AS "saveId", s.credits
    FROM bym.launcher_referral_code c
    JOIN bym."user" u ON u.userid = c.user_id
    JOIN bym.save s ON s.basesaveid = u.save_basesaveid AND s.type = ?
    WHERE c.code = ? AND NOT u.banned AND u.archived_at IS NULL
    FOR UPDATE OF u, s`, [BaseType.MAIN, code]);

  if (!inviter) fail(Status.BAD_REQUEST, "O codigo de convite informado e invalido.");
  if (inviter.userId === inviteeUserId) {
    fail(Status.BAD_REQUEST, "Nao e possivel usar o proprio codigo de convite.");
  }
  if (inviter.credits > MAX_CREDITS - REFERRAL_REWARD_SHINY) {
    fail(Status.CONFLICT, "O jogador que convidou atingiu o limite de Shiny e nao pode receber a recompensa.");
  }

  const [reward] = await em.execute<{ inviterUserId: number }[]>(`
    INSERT INTO bym.launcher_referral_reward (invitee_user_id, inviter_user_id, referral_code, rewarded_shiny)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (invitee_user_id) DO NOTHING
    RETURNING inviter_user_id AS "inviterUserId"`,
  [inviteeUserId, inviter.userId, code, REFERRAL_REWARD_SHINY]);
  if (!reward) return;

  await em.execute(`UPDATE bym.save SET credits = credits + ? WHERE basesaveid = ?`,
    [REFERRAL_REWARD_SHINY, inviter.saveId], "run");
  await em.execute(`UPDATE bym."user" SET sendinvite = sendinvite + 1 WHERE userid = ?`,
    [inviter.userId], "run");
}