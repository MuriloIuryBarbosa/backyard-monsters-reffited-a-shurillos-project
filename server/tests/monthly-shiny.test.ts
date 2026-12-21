import { expect, test } from "bun:test";
import { getMonthlyShiny, monthlyGrantDate, monthlyPeriod, monthlyShinySchema, runMonthlyShiny } from "../src/services/launcher/monthlyShiny.js";
import type { PostgresEM } from "../src/types/PostgresEM.js";

const settings = { revision: 1, day: 20, amount: 500, activeDays: 30 };

test("the monthly grant is scheduled for the configured day and handles short months", () => {
  expect(monthlyGrantDate(20, new Date("2026-12-05T10:00:00Z")).toISOString()).toBe("2026-12-20T13:00:00.000Z");
  expect(monthlyGrantDate(31, new Date("2027-02-01T00:00:00Z")).toISOString()).toBe("2027-02-28T13:00:00.000Z");
  expect(monthlyGrantDate(31, new Date("2028-02-01T00:00:00Z")).toISOString()).toBe("2028-02-29T13:00:00.000Z");
  expect(monthlyGrantDate(20, new Date("2026-12-31T22:00:00Z"), true).toISOString()).toBe("2027-01-20T13:00:00.000Z");
  expect(monthlyPeriod(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
});

test("moderators can configure valid monthly values and an optional activity window", () => {
  expect(monthlyShinySchema.parse({ ...settings, day: 31, amount: 1000, activeDays: null })).toMatchObject({ day: 31, amount: 1000, activeDays: null });
  expect(monthlyShinySchema.safeParse({ ...settings, day: 32 }).success).toBe(false);
  expect(monthlyShinySchema.safeParse({ ...settings, amount: 0 }).success).toBe(false);
  expect(monthlyShinySchema.safeParse({ ...settings, activeDays: -1 }).success).toBe(false);
});

test("a completed period displays next month's payment even after changing the configured day", async () => {
  const em = { execute: async (sql: string) => sql.includes("shiny_monthly_settings")
    ? [{ ...settings, day: 31, amount: 1000 }] : [{ period: "2026-12", ranAt: 1797771600 }] } as unknown as PostgresEM;
  const result = await getMonthlyShiny(em, new Date("2026-12-20T15:00:00Z"));
  expect(new Date(result.nextAt * 1000).toISOString()).toBe("2027-01-31T13:00:00.000Z");
  expect(result.due).toBe(false);
  expect(result.amount).toBe(1000);
});

test("the job skips crediting before the scheduled hour or after a legacy ledger claim", async () => {
  const queries: string[] = [];
  const tx = { execute: async (sql: string) => {
    queries.push(sql);
    if (sql.includes("shiny_monthly_settings")) return [settings];
    if (sql.includes("INSERT INTO bym.job_run")) return [];
    throw new Error("Payment attempted without a monthly claim");
  } };
  const em = { transactional: async (run: (transaction: typeof tx) => Promise<unknown>) => run(tx) } as unknown as PostgresEM;
  expect(await runMonthlyShiny(em, new Date("2026-12-20T12:59:59Z"))).toBeNull();
  expect(queries).toHaveLength(1);
  expect(await runMonthlyShiny(em, new Date("2026-12-21T01:00:00Z"))).toBeNull();
  expect(queries).toHaveLength(3);
});
