import z from "zod";
import { Status } from "../../enums/StatusCodes.js";
import { ServerRole } from "../../database/models/user.model.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { postgres } from "../../server.js";
import type { PostgresEM } from "../../types/PostgresEM.js";
import { getMonthlyShiny, monthlyShinySchema } from "./monthlyShiny.js";
import { creditShinyDistribution, distributionColumns, eligibleYard, maxShinyBalance, type ShinyDistribution as Distribution } from "./shinyDistributions.js";

const positiveInt = z.number().int().min(1).max(maxShinyBalance);
const epoch = z.number().int().min(946684800).max(4102444800);
const revisionSchema = z.strictObject({ id: z.uuid().nullable(), revision: z.number().int().nonnegative() });

export const signupPromotionSchema = z.discriminatedUnion("action", [
  revisionSchema.extend({ action: z.literal("save"), startsAt: epoch, endsAt: epoch,
    startingBalance: positiveInt, accountLimit: positiveInt.nullable() }),
  revisionSchema.extend({ action: z.literal("stop") }),
]);

export const shinyDistributionSchema = z.strictObject({
  eventName: z.string().trim().min(1).max(100),
  amount: positiveInt,
  activeDays: z.number().int().min(1).max(365),
});

type Promotion = {
  id: string; revision: number; startsAt: number; endsAt: number; startingBalance: number;
  accountLimit: number | null; awardedCount: number; state: string;
};

const promotionColumns = `id, revision, extract(epoch FROM starts_at)::float8 AS "startsAt",
  extract(epoch FROM ends_at)::float8 AS "endsAt", starting_balance AS "startingBalance",
  account_limit AS "accountLimit", awarded_count AS "awardedCount",
  CASE WHEN stopped_at IS NOT NULL THEN 'stopped' WHEN ends_at <= clock_timestamp() THEN 'ended'
       WHEN account_limit <= awarded_count THEN 'full' WHEN starts_at > clock_timestamp() THEN 'scheduled'
       ELSE 'active' END AS state`;

function fail(status: Status, message: string): never {
  throw new ClientSafeError({ status, message, data: {} });
}

async function checkModerator(em: PostgresEM, actor: number) {
  const [row] = await em.execute(`SELECT userid FROM bym."user"
    WHERE userid = ? AND server_role = ? AND NOT banned AND archived_at IS NULL FOR SHARE`,
    [actor, ServerRole.MODERATOR]);
  if (!row) fail(Status.FORBIDDEN, "Sessão de moderação indisponível.");
}

export const moderationShiny = async (actor: number) => {
  const db = postgres.em.getConnection();
  const [[promotion], [pending], history, monthly] = await Promise.all([
    db.execute<Promotion[]>(`SELECT ${promotionColumns} FROM bym.shiny_signup_promotion ORDER BY created_at DESC, id DESC LIMIT 1`),
    db.execute<Distribution[]>(`SELECT ${distributionColumns} FROM (
      SELECT * FROM bym.shiny_distribution WHERE actor_id = ? ORDER BY created_at DESC, id DESC LIMIT 1
    ) latest WHERE applied IS NULL AND expires_at > clock_timestamp()`, [actor]),
    db.execute<Distribution[]>(`SELECT ${distributionColumns} FROM bym.shiny_distribution
      WHERE applied IS NOT NULL ORDER BY applied_at DESC, id DESC LIMIT 20`),
    getMonthlyShiny(postgres.em),
  ]);
  return { promotion: promotion ?? null, pending: pending ?? null, history, monthly };
};

export const updateMonthlyShiny = (actor: number, input: z.infer<typeof monthlyShinySchema>) =>
  postgres.em.transactional(async (em) => {
    await checkModerator(em, actor);
    const [updated] = await em.execute(`UPDATE bym.shiny_monthly_settings SET
      grant_day = ?, amount = ?, active_days = ?, revision = revision + 1,
      updated_by = ?, updated_at = clock_timestamp()
      WHERE singleton AND revision = ? RETURNING revision`,
    [input.day, input.amount, input.activeDays, actor, input.revision]);
    if (!updated) fail(Status.CONFLICT, "O envio mensal mudou. Atualize o painel e tente novamente.");
  });

export const updateSignupPromotion = (actor: number, input: z.infer<typeof signupPromotionSchema>) =>
  postgres.em.transactional(async (em) => {
    await checkModerator(em, actor);
    await em.execute("SELECT pg_advisory_xact_lock(96341, 1)");
    const [current] = await em.execute<Promotion[]>(`SELECT ${promotionColumns}
      FROM bym.shiny_signup_promotion ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE`);
    if ((current?.id ?? null) !== input.id || (current?.revision ?? 0) !== input.revision)
      fail(Status.CONFLICT, "A promoção mudou. Atualize o painel e tente novamente.");

    const open = current && current.state !== "ended" && current.state !== "stopped";
    if (input.action === "stop") {
      if (open) await em.execute(`UPDATE bym.shiny_signup_promotion SET stopped_at = clock_timestamp(),
        revision = revision + 1, updated_by = ? WHERE id = ?`, [actor, current.id], "run");
      return;
    }

    const { startsAt, endsAt, startingBalance, accountLimit } = input;
    if (endsAt <= startsAt || endsAt <= Date.now() / 1000)
      fail(Status.BAD_REQUEST, "O encerramento precisa ser futuro e posterior ao início.");
    if (open) {
      if (accountLimit !== null && accountLimit < current.awardedCount)
        fail(Status.BAD_REQUEST, "O limite deve cobrir as contas que já receberam Shiny.");
      const effectiveStart = current.state === "scheduled" && current.awardedCount === 0 ? startsAt : current.startsAt;
      await em.execute(`UPDATE bym.shiny_signup_promotion SET starts_at = to_timestamp(?), ends_at = to_timestamp(?),
        starting_balance = ?, account_limit = ?, revision = revision + 1, updated_by = ? WHERE id = ?`,
      [effectiveStart, endsAt, startingBalance, accountLimit, actor, current.id], "run");
      return;
    }

    if (current?.state === "ended") await em.execute(`UPDATE bym.shiny_signup_promotion
      SET stopped_at = ends_at WHERE id = ? AND stopped_at IS NULL`, [current.id], "run");
    await em.execute(`INSERT INTO bym.shiny_signup_promotion (id, starts_at, ends_at, starting_balance, account_limit, updated_by)
      VALUES (?, to_timestamp(?), to_timestamp(?), ?, ?, ?)`,
    [crypto.randomUUID(), startsAt, endsAt, startingBalance, accountLimit, actor], "run");
  });

export const previewShinyDistribution = (actor: number, input: z.infer<typeof shinyDistributionSchema>) =>
  postgres.em.transactional(async (em) => {
    await checkModerator(em, actor);
    const id = crypto.randomUUID();
    await em.execute(`DELETE FROM bym.shiny_distribution
      WHERE actor_id = ? AND applied IS NULL AND expires_at <= clock_timestamp()`, [actor], "run");
    await em.execute(`INSERT INTO bym.shiny_distribution (id, actor_id, event_name, amount, active_days) VALUES (?, ?, ?, ?, ?)`,
    [id, actor, input.eventName, input.amount, input.activeDays], "run");
    const [distribution] = await em.execute<Distribution[]>(`
      WITH recipients AS (
        INSERT INTO bym.shiny_distribution_recipient (distribution_id, player_id, save_id)
        SELECT d.id, u.userid, s.basesaveid FROM bym.shiny_distribution d
        JOIN bym.save s ON s.savetime >= floor(extract(epoch FROM d.created_at)) - d.active_days * 86400
        JOIN bym."user" u ON u.save_basesaveid = s.basesaveid
        WHERE d.id = ? AND ${eligibleYard} AND s.credits <= ? - d.amount RETURNING 1
      )
      UPDATE bym.shiny_distribution SET eligible = (SELECT count(*)::int FROM recipients)
      WHERE id = ? RETURNING ${distributionColumns}
    `, [id, maxShinyBalance, id]);
    return distribution;
  });

export const applyShinyDistribution = (actor: number, id: string) => postgres.em.transactional(async (em) => {
  await checkModerator(em, actor);
  const [distribution] = await em.execute<Distribution[]>(`SELECT ${distributionColumns} FROM bym.shiny_distribution
    WHERE id = ? AND actor_id = ? FOR UPDATE`, [id, actor]);
  if (!distribution) fail(Status.NOT_FOUND, "Prévia de envio indisponível.");
  if (distribution.applied !== null) return distribution;
  if (distribution.expiresAt <= Date.now() / 1000 || distribution.eligible === 0)
    fail(Status.CONFLICT, "Gere uma prévia válida com destinatários para confirmar o envio.");

  return creditShinyDistribution(em, id, distribution.amount);
});

export async function reserveSignupShiny(em: PostgresEM, playerId: number) {
  await em.execute(`
    WITH awarded AS (
      UPDATE bym.shiny_signup_promotion SET awarded_count = awarded_count + 1
      WHERE stopped_at IS NULL AND starts_at <= clock_timestamp() AND ends_at > clock_timestamp()
        AND (account_limit IS NULL OR awarded_count < account_limit)
      RETURNING id, starting_balance
    )
    INSERT INTO bym.shiny_signup_award (player_id, promotion_id, starting_balance)
      SELECT ?, id, starting_balance FROM awarded
  `, [playerId], "run");
}
