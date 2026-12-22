import { beforeEach, expect, mock, test } from "bun:test";
import { User } from "../src/database/models/user.model.js";

type Entry = { device: string; id: number; version: number; expired: boolean };
let entries: Entry[];
let users: Map<number, User>;
const valid = (entry: Entry, requireVerified: boolean) => {
  const user = users.get(entry.id);
  return user && !entry.expired && user.website_session_version === entry.version && !user.banned && !user.archived_at &&
    (!requireVerified || user.discord_verified);
};
const execute = mock(async (sql: string, args: unknown[]) => {
  if (sql.startsWith("INSERT")) {
    const [device, id, version] = args as [string, number, number];
    const previous = entries.find((entry) => entry.device === device && entry.id === id);
    if (!previous) entries.push({ device, id, version, expired: false });
    else if (previous.version <= version) Object.assign(previous, { version, expired: false });
    return [];
  }
  if (sql.startsWith("DELETE")) {
    entries = entries.filter((entry) => entry.device !== args[0] || entry.id !== args[1]);
    return [];
  }
  if (sql.startsWith("UPDATE")) {
    const entry = entries.find((item) => item.device === args[0] && item.id === args[1] && valid(item, Boolean(args[2])));
    return entry ? [{ version: entry.version }] : [];
  }
  return entries.filter((entry) => entry.device === args[0] && valid(entry, Boolean(args[1]))).map((entry) => {
    const user = users.get(entry.id)!;
    return { id: user.userid, username: user.username, email: user.email };
  });
});
mock.module("../src/server.js", () => ({
  postgres: { em: { getConnection: () => ({ execute }), findOne: async (_entity: typeof User, where: { userid: number }) => users.get(where.userid) ?? null } },
  redis: {},
}));

const { browserDeviceHash, newBrowserDevice, forgetBrowserAccount, listBrowserAccounts, rememberBrowserAccount, rememberedBrowserUser } =
  await import("../src/services/launcher/browserAccounts.js");

beforeEach(() => {
  entries = [];
  users = new Map([1, 2].map((id) => [id, Object.assign(new User(), { userid: id, username: "Player" + id, email: `p${id}@example.test`,
    website_session_version: 1, banned: false, archived_at: null, discord_verified: true })]));
});

test("remembered browser accounts use distinct opaque device credentials and never store passwords", async () => {
  const raw = newBrowserDevice();
  const device = browserDeviceHash(raw)!;
  const other = browserDeviceHash(newBrowserDevice())!;
  expect(raw).not.toBe(device);
  expect(device).toMatch(/^[a-f0-9]{64}$/);
  expect(other).not.toBe(device);
  expect(browserDeviceHash("invalid")).toBeNull();
  expect(browserDeviceHash(undefined)).toBeNull();
  await rememberBrowserAccount(device, users.get(1)!);
  await rememberBrowserAccount(device, users.get(2)!);
  expect(await listBrowserAccounts(device, false)).toEqual([
    { id: 1, username: "Player1", email: "p1@example.test" }, { id: 2, username: "Player2", email: "p2@example.test" },
  ]);
  expect(await listBrowserAccounts(other, false)).toEqual([]);
  expect(await rememberedBrowserUser(other, 1, false)).toBeNull();
  expect(await rememberedBrowserUser(device, 2, false)).toBe(users.get(2)!);
  await forgetBrowserAccount(device, 1);
  expect(await rememberedBrowserUser(device, 1, false)).toBeNull();
  expect(await rememberedBrowserUser(device, 2, false)).not.toBeNull();
});

test("credential changes, bans, archived accounts, expiry and missing verification invalidate saved logins", async () => {
  const device = browserDeviceHash(newBrowserDevice())!;
  const user = users.get(1)!;
  await rememberBrowserAccount(device, user);
  user.website_session_version++;
  expect(await rememberedBrowserUser(device, 1, false)).toBeNull();
  expect(await listBrowserAccounts(device, false)).toEqual([]);
  await rememberBrowserAccount(device, user);
  user.banned = true;
  expect(await rememberedBrowserUser(device, 1, false)).toBeNull();
  user.banned = false;
  user.archived_at = new Date();
  expect(await rememberedBrowserUser(device, 1, false)).toBeNull();
  user.archived_at = null;
  user.discord_verified = false;
  expect(await rememberedBrowserUser(device, 1, true)).toBeNull();
  expect(await rememberedBrowserUser(device, 1, false)).not.toBeNull();
  entries[0].expired = true;
  expect(await rememberedBrowserUser(device, 1, false)).toBeNull();
});
