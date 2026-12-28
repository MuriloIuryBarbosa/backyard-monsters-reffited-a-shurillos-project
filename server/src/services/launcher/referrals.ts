import { randomBytes } from "node:crypto";
import { BaseType } from "../../enums/Base.js";
import { getDefaultBaseData } from "../../game-data/getDefaultBaseData.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { postgres } from "../../server.js";
import type { PostgresEM } from "../../types/PostgresEM.js";
import { User } from "../../database/models/user.model.js";
import { publicServerUrl } from "../../config/publicServerUrl.js";
import z from "zod";

const CODE_LENGTH = 8;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_REGEX = /^[A-Z0-9]{8}$/;
const MAX_CREDITS = 2147483647;

export const referralSettingsSchema = z.strictObject({
  revision: z.number().int().positive(),
  enabled: z.boolean(),
  amount: z.number().int().min(1).max(MAX_CREDITS),
});

type ReferralSettings = z.infer<typeof referralSettingsSchema>;

type ReferralInviteStats = {
  invites: number;
  shinyEarned: number;
};

type ReferralInviter = {
  userId: number;
  saveId: number | null;
  credits: number | null;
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

export async function getReferralInvite(userId: number) {
  return postgres.em.transactional(async (em) => {
    const code = await ensureReferralCode(em, userId);
    const [stats] = await em.execute<ReferralInviteStats[]>(`
      SELECT count(*)::int AS invites, coalesce(sum(rewarded_shiny), 0)::float8 AS "shinyEarned"
      FROM bym.launcher_referral_reward
      WHERE inviter_user_id = ?`, [userId]);
    const settings = await getReferralSettings(em);

    return {
      code,
      reward: settings.enabled ? settings.amount : 0,
      enabled: settings.enabled,
      invites: stats?.invites ?? 0,
      shinyEarned: stats?.shinyEarned ?? 0,
      inviteLink: `${publicServerUrl()}/painel/?convite=${code}#cadastro`,
    };
  });
}

export async function getReferralSettings(em: PostgresEM): Promise<ReferralSettings> {
  const [settings] = await em.execute<ReferralSettings[]>(
    `SELECT enabled, amount, revision FROM bym.launcher_referral_settings WHERE singleton`,
  );
  if (!settings) throw new Error("Referral settings missing");
  return settings;
}

export async function getReferralManagement(page: number) {
  const limit = 25;
  const offset = (page - 1) * limit;
  const [settings, rows] = await Promise.all([
    getReferralSettings(postgres.em),
    postgres.em.execute<{ userId: number; username: string; code: string; conversions: number; shiny: string }[]>(`
      SELECT u.userid AS "userId", u.username, c.code, count(r.invitee_user_id)::int AS conversions,
        coalesce(sum(r.rewarded_shiny), 0)::text AS shiny
      FROM bym.launcher_referral_code c JOIN bym."user" u ON u.userid = c.user_id
      LEFT JOIN bym.launcher_referral_reward r ON r.inviter_user_id = c.user_id
      GROUP BY u.userid, u.username, c.code
      ORDER BY conversions DESC, u.userid ASC LIMIT ? OFFSET ?`, [limit + 1, offset]),
  ]);
  return { settings, page, hasMore: rows.length > limit, rows: rows.slice(0, limit) };
}

export async function updateReferralSettings(actor: number, input: ReferralSettings) {
  const [updated] = await postgres.em.execute(`
    UPDATE bym.launcher_referral_settings SET enabled = ?, amount = ?, revision = revision + 1,
      updated_by = ?, updated_at = clock_timestamp()
    WHERE singleton AND revision = ? RETURNING revision`,
  [input.enabled, input.amount, actor, input.revision]);
  if (!updated) fail(Status.CONFLICT, "A campanha mudou. Atualize e tente novamente.");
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
    LEFT JOIN bym.save s ON s.basesaveid = u.save_basesaveid AND s.type = ?
    WHERE c.code = ? AND NOT u.banned AND u.archived_at IS NULL
    FOR UPDATE OF u`, [BaseType.MAIN, code]);

  if (!inviter) fail(Status.BAD_REQUEST, "O codigo de convite informado e invalido.");
  if (inviter.userId === inviteeUserId) {
    fail(Status.BAD_REQUEST, "Nao e possivel usar o proprio codigo de convite.");
  }
  const [settings] = await em.execute<ReferralSettings[]>(`
    SELECT enabled, amount, revision FROM bym.launcher_referral_settings WHERE singleton FOR SHARE`);
  if (!settings) throw new Error("Referral settings missing");
  const amount = settings.enabled ? settings.amount : 0;
  if (inviter.credits !== null && inviter.credits > MAX_CREDITS - amount) {
    fail(Status.CONFLICT, "O jogador que convidou atingiu o limite de Shiny e nao pode receber a recompensa.");
  }
  if (inviter.saveId === null && amount > 0) {
    const [balance] = await em.execute<{ pending: string; initial: number }[]>(`
      SELECT coalesce((SELECT sum(rewarded_shiny) FROM bym.launcher_referral_reward
        WHERE inviter_user_id = ? AND credited_at IS NULL), 0)::text AS pending,
        coalesce((SELECT credits FROM bym.save WHERE userid = ? AND type = ? ORDER BY basesaveid LIMIT 1),
          (SELECT starting_balance FROM bym.shiny_signup_award WHERE player_id = ? AND claimed_at IS NULL), ?) AS initial`,
    [inviter.userId, inviter.userId, BaseType.MAIN, inviter.userId,
      getDefaultBaseData(Object.assign(new User(), { userid: inviter.userId }), BaseType.MAIN).credits]);
    if (Number(balance.pending) > MAX_CREDITS - balance.initial - amount)
      fail(Status.CONFLICT, "O jogador que convidou atingiu o limite de Shiny e nao pode receber a recompensa.");
  }

  const [reward] = await em.execute<{ inviterUserId: number }[]>(`
    INSERT INTO bym.launcher_referral_reward (invitee_user_id, inviter_user_id, referral_code, rewarded_shiny, credited_at)
    VALUES (?, ?, ?, ?, CASE WHEN ? OR ? = 0 THEN clock_timestamp() ELSE NULL END)
    ON CONFLICT (invitee_user_id) DO NOTHING
    RETURNING inviter_user_id AS "inviterUserId"`,
  [inviteeUserId, inviter.userId, code, amount, inviter.saveId !== null, amount]);
  if (!reward) return;

  if (inviter.saveId !== null && amount > 0) {
    const [credited] = await em.execute(`UPDATE bym.save SET credits = credits + ?
      WHERE basesaveid = ? AND credits <= ? - ? RETURNING basesaveid`,
    [amount, inviter.saveId, MAX_CREDITS, amount]);
    if (!credited) fail(Status.CONFLICT, "O jogador que convidou atingiu o limite de Shiny.");
  }
  await em.execute(`UPDATE bym."user" SET sendinvite = sendinvite + 1 WHERE userid = ?`,
    [inviter.userId], "run");
}