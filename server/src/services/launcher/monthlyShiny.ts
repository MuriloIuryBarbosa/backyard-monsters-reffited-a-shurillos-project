import z from "zod";
import type { PostgresEM } from "../../types/PostgresEM.js";
import { logger } from "../../utils/logger.js";
import { creditShinyDistribution, eligibleYard, maxShinyBalance } from "./shinyDistributions.js";

const jobName = "monthly-shiny";
const grantHourUTC = 13;

export const monthlyShinySchema = z.strictObject({
  revision: z.number().int().positive(),
  day: z.number().int().min(1).max(31),
  amount: z.number().int().min(1).max(maxShinyBalance),
  activeDays: z.number().int().min(1).max(365).nullable(),
});

type MonthlySettings = z.infer<typeof monthlyShinySchema>;
type JobRecord = { period: string; ranAt: number };

const settingsColumns = `revision, grant_day AS day, amount, active_days AS "activeDays"`;

/** Preserve the month key and UTC grant hour used by the previous monthly job. */
export function monthlyGrantDate(day: number, now: Date, nextMonth = false): Date {
  const month = now.getUTCMonth() + Number(nextMonth);
  const year = now.getUTCFullYear();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay), grantHourUTC));
}

export const monthlyPeriod = (now: Date) => `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

export async function getMonthlyShiny(em: PostgresEM, now = new Date()) {
  const [[settings], [lastRun]] = await Promise.all([
    em.execute<MonthlySettings[]>(`SELECT ${settingsColumns} FROM bym.shiny_monthly_settings WHERE singleton`),
    em.execute<JobRecord[]>(`SELECT period, floor(extract(epoch FROM ran_at))::float8 AS "ranAt"
      FROM bym.job_run WHERE job = ? ORDER BY period DESC LIMIT 1`, [jobName]),
  ]);
  const paidThisMonth = lastRun?.period === monthlyPeriod(now);
  const nextAt = monthlyGrantDate(settings.day, now, paidThisMonth).getTime() / 1000;
  return { ...settings, nextAt, due: nextAt <= now.getTime() / 1000, lastRun: lastRun ?? null };
}

export const runMonthlyShiny = (manager: PostgresEM, now = new Date()) => manager.transactional(async (em) => {
  const [settings] = await em.execute<MonthlySettings[]>(`SELECT ${settingsColumns}
    FROM bym.shiny_monthly_settings WHERE singleton FOR UPDATE`);
  if (now < monthlyGrantDate(settings.day, now)) return null;

  const period = monthlyPeriod(now);
  const [claim] = await em.execute(`INSERT INTO bym.job_run (job, period, ran_at)
    VALUES (?, ?, to_timestamp(?)) ON CONFLICT (job, period) DO NOTHING RETURNING period`,
    [jobName, period, now.getTime() / 1000]);
  if (!claim) return null;

  const id = crypto.randomUUID();
  await em.execute(`INSERT INTO bym.shiny_distribution (id, actor_id, event_name, amount, active_days, created_at)
    VALUES (?, NULL, ?, ?, ?, to_timestamp(?))`,
    [id, `Shiny mensal · ${period}`, settings.amount, settings.activeDays, now.getTime() / 1000], "run");

  await em.execute(`
    WITH recipients AS (
      INSERT INTO bym.shiny_distribution_recipient (distribution_id, player_id, save_id)
      SELECT d.id, u.userid, s.basesaveid FROM bym.shiny_distribution d
      CROSS JOIN bym."user" u
      JOIN bym.save s ON s.basesaveid = u.save_basesaveid
      WHERE d.id = ? AND ${eligibleYard} AND s.credits <= ? - d.amount
        AND (d.active_days IS NULL OR EXISTS (
          SELECT 1 FROM bym.save active_yard WHERE active_yard.saveuserid = u.userid
            AND active_yard.type IN ('main', 'inferno', 'outpost')
            AND active_yard.savetime >= floor(extract(epoch FROM d.created_at)) - d.active_days * 86400
        )) RETURNING 1
    )
    UPDATE bym.shiny_distribution SET eligible = (SELECT count(*)::int FROM recipients) WHERE id = ?
  `, [id, maxShinyBalance, id], "run");

  return creditShinyDistribution(em, id, settings.amount);
});

export function startMonthlyShinyScheduler(manager: PostgresEM) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const result = await runMonthlyShiny(manager.fork());
      if (result) logger.info("Monthly Shiny granted to {players} accounts: {amount} each", {
        players: result.applied, amount: result.amount,
      });
    } catch (error) {
      logger.error("Monthly Shiny job failed: {error}", { error });
    } finally {
      running = false;
    }
  };
  void tick();
  setInterval(() => void tick(), 60_000);
}
