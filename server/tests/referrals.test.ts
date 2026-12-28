import { beforeEach, expect, mock, test } from "bun:test";
import type { PostgresEM } from "../src/types/PostgresEM.js";
import { Save } from "../src/database/models/save.model.js";
import { User } from "../src/database/models/user.model.js";

let saveId: number | null;
let enabled: boolean;
let amount: number;
let duplicate: boolean;
let pendingAmount: string;
let inviteCode: string | null;
let statements: { sql: string; args: unknown[] }[];
const execute = mock(async (sql: string, args: unknown[] = []) => {
  statements.push({ sql, args });
  if (sql.includes("SELECT code FROM bym.launcher_referral_code")) return inviteCode ? [{ code: inviteCode }] : [];
  if (sql.includes("INSERT INTO bym.launcher_referral_code")) {
    inviteCode = args[1] as string;
    return [{ code: inviteCode }];
  }
  if (sql.includes('AS "shinyEarned"')) return [{ invites: 0, shinyEarned: 0 }];
  if (sql.includes('AS "saveId"')) return [{ userId: 7, saveId, credits: saveId === null ? null : 100 }];
  if (sql.includes("FROM bym.launcher_referral_settings")) return [{ enabled, amount, revision: 1 }];
  if (sql.includes("AS pending")) return [{ pending: pendingAmount, initial: 1000 }];
  if (sql.includes("INSERT INTO bym.launcher_referral_reward")) return duplicate ? [] : [{ inviterUserId: 7 }];
  if (sql.includes("UPDATE bym.save")) return [{ basesaveid: saveId }];
  return [];
});
mock.module("../src/server.js", () => ({ postgres: { em: {
  execute, transactional: async (fn: (tx: { execute: typeof execute }) => unknown) => fn({ execute }),
} }, redis: {} }));
const { applyReferralReward, getReferralInvite, referralSettingsSchema } = await import("../src/services/launcher/referrals.js");
const em = { execute } as PostgresEM;

beforeEach(() => {
  saveId = 42;
  enabled = true;
  amount = 5000;
  duplicate = false;
  pendingAmount = "0";
  inviteCode = null;
  statements = [];
});

test("generates a reusable invite using the configured public origin without a request Origin header", async () => {
  const previous = process.env.SERVER_URL;
  process.env.SERVER_URL = "https://jogo.example.test";
  try {
    const first = await getReferralInvite(7);
    expect(first.code).toMatch(/^[A-Z0-9]{8}$/);
    expect(first.inviteLink).toBe(`https://jogo.example.test/painel/?convite=${first.code}#cadastro`);
    const second = await getReferralInvite(7);
    expect(second.code).toBe(first.code);
    expect(statements.filter(row => row.sql.includes("INSERT INTO bym.launcher_referral_code"))).toHaveLength(1);
  } finally {
    if (previous === undefined) delete process.env.SERVER_URL;
    else process.env.SERVER_URL = previous;
  }
});

test("referral credits the configured amount only once", async () => {
  amount = 7000;
  await applyReferralReward(em, 8, "abcdefgh");
  expect(statements.find(row => row.sql.includes("INSERT INTO bym.launcher_referral_reward"))?.args.slice(0, 4))
    .toEqual([8, 7, "ABCDEFGH", 7000]);
  expect(statements.find(row => row.sql.includes("UPDATE bym.save"))?.args.slice(0, 2)).toEqual([7000, 42]);
  statements = [];
  duplicate = true;
  await applyReferralReward(em, 8, "ABCDEFGH");
  expect(statements.some(row => row.sql.includes("UPDATE bym.save"))).toBe(false);
  expect(statements.some(row => row.sql.includes("SET sendinvite"))).toBe(false);
});

test("paused rewards still record conversions without paying", async () => {
  enabled = false;
  await applyReferralReward(em, 8, "ABCDEFGH");
  expect(statements.find(row => row.sql.includes("INSERT INTO bym.launcher_referral_reward"))?.args.slice(3))
    .toEqual([0, true, 0]);
  expect(statements.some(row => row.sql.includes("UPDATE bym.save"))).toBe(false);
  expect(statements.some(row => row.sql.includes("SET sendinvite"))).toBe(true);
});

test("a player without a yard receives a pending reward", async () => {
  saveId = null;
  await applyReferralReward(em, 8, "ABCDEFGH");
  expect(statements.find(row => row.sql.includes("INSERT INTO bym.launcher_referral_reward"))?.args.slice(3))
    .toEqual([5000, false, 5000]);
  expect(statements.some(row => row.sql.includes("UPDATE bym.save"))).toBe(false);
});

test("pending rewards cannot make the first yard exceed the balance limit", async () => {
  saveId = null;
  pendingAmount = "2147480000";
  await expect(applyReferralReward(em, 8, "ABCDEFGH")).rejects.toThrow();
  expect(statements.some(row => row.sql.includes("INSERT INTO bym.launcher_referral_reward"))).toBe(false);
});

test("pending rewards are credited when the first yard is created", async () => {
  const owner = Object.assign(new User(), { userid: 7, username: "Ana", save: null });
  const queries: string[] = [];
  const tx = {
    findOneOrFail: async () => owner,
    findOne: async () => null,
    create: (_entity: typeof Save, data: Partial<Save>) => Object.assign(new Save(), data),
    persist: () => {},
    execute: async (sql: string) => {
      queries.push(sql);
      if (sql.includes("nextval")) return [{ baseid: "123" }];
      if (sql.includes("shiny_signup_award")) return [{ starting_balance: 2000 }];
      if (sql.includes("AS total")) return [{ total: "5000" }];
      return [];
    },
  };
  const manager = { transactional: async (fn: (value: typeof tx) => unknown) => fn(tx) } as PostgresEM;
  const save = await Save.createMainSave(manager, owner);
  expect(save.credits).toBe(7000);
  expect(owner.save).toBe(save);
  expect(queries.some(sql => sql.includes("SET credited_at = clock_timestamp()"))).toBe(true);
});

test("invalid codes, self referrals and invalid settings are rejected", async () => {
  await expect(applyReferralReward(em, 8, "bad")).rejects.toThrow();
  await expect(applyReferralReward(em, 7, "ABCDEFGH")).rejects.toThrow();
  expect(referralSettingsSchema.safeParse({ revision: 1, enabled: true, amount: 0 }).success).toBe(false);
});
