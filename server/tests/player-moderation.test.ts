import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { ServerRole, User } from "../src/database/models/user.model.js";
import { SessionType } from "../src/enums/SessionType.js";
import { Status } from "../src/enums/StatusCodes.js";
import type { ChatClient } from "../src/chat/chatState.js";

const accounts = new Map<number, User>();
const deleteToken = mock(async (_key: string) => 1);
const findOne = async (_entity: typeof User, where: { userid: number }) => accounts.get(where.userid) ?? null;

mock.module("../src/server.js", () => ({
  postgres: { em: { transactional: async (action: (em: { findOne: typeof findOne }) => Promise<unknown>) => action({ findOne }) } },
  redis: { del: deleteToken },
}));

const { changePlayerBan, playerBanSchema } = await import("../src/services/launcher/moderationPlayers.js");
const { sessionMatchesAccount } = await import("../src/middleware/auth.js");
const { clients } = await import("../src/chat/chatState.js");

let player: User;

beforeEach(() => {
  const actor = Object.assign(new User(), { userid: 1, server_role: ServerRole.MODERATOR });
  player = Object.assign(new User(), { userid: 2, email: "player@example.test" });
  accounts.set(actor.userid, actor);
  accounts.set(player.userid, player);
  deleteToken.mockClear();
});

afterEach(() => {
  clients.clear();
  accounts.clear();
});

test("a player ban requires a reason", () => {
  expect(playerBanSchema.safeParse({ banned: true, reason: "   " }).success).toBe(false);
  expect(playerBanSchema.safeParse({ banned: true, reason: "x".repeat(301) }).success).toBe(false);
  expect(playerBanSchema.parse({ banned: true, reason: "  Spam  " })).toEqual({ banned: true, reason: "Spam" });
  expect(playerBanSchema.safeParse({ banned: false }).success).toBe(true);
});

test("ban and unban revoke current and legacy sessions without modifying archived status", async () => {
  const previousSession = { userid: player.userid, email: player.email, discordId: null,
    sessionType: SessionType.GAME, websiteSessionVersion: 0 };
  const legacySession = { email: player.email, discordId: null, sessionType: SessionType.GAME };
  const close = mock(() => {});
  clients.set(player.userid, { ws: { close } } as unknown as ChatClient);

  await changePlayerBan(1, 2, { banned: true, reason: "Spam" });
  expect(player).toMatchObject({ banned: true, ban_reason: "Spam", website_session_version: 1, legacy_email_sessions_disabled: true });
  expect(player.banned_at).toBeInstanceOf(Date);
  expect(close).toHaveBeenCalledTimes(1);
  expect(deleteToken).toHaveBeenCalledWith("chat-token:2");

  await changePlayerBan(1, 2, { banned: true, reason: "Repetição" });
  expect(player.ban_reason).toBe("Spam");
  expect(player.website_session_version).toBe(1);

  await changePlayerBan(1, 2, { banned: false });
  expect(player).toMatchObject({ banned: false, banned_at: null, ban_reason: null, website_session_version: 2 });
  expect(sessionMatchesAccount(previousSession, player)).toBe(false);
  expect(sessionMatchesAccount(legacySession, player)).toBe(false);
  expect(sessionMatchesAccount({ ...previousSession, websiteSessionVersion: 2 }, player)).toBe(true);
});

test("a legacy banned account can be unbanned and banned again while remaining archived", async () => {
  const archivedAt = new Date();
  player.banned = true;
  player.archived_at = archivedAt;
  await changePlayerBan(1, 2, { banned: false });
  expect(player).toMatchObject({ banned: false, archived_at: archivedAt, website_session_version: 1, legacy_email_sessions_disabled: true });
  await changePlayerBan(1, 2, { banned: true, reason: "Spam" });
  expect(player).toMatchObject({ banned: true, archived_at: archivedAt, ban_reason: "Spam", website_session_version: 2 });
});

test("a player or a moderator targeting a protected account cannot alter a ban", async () => {
  await expect(changePlayerBan(2, 1, { banned: true, reason: "Spam" })).rejects.toMatchObject({ status: Status.FORBIDDEN });
  await expect(changePlayerBan(1, 1, { banned: true, reason: "Spam" })).rejects.toMatchObject({ status: Status.FORBIDDEN });
  player.server_role = ServerRole.MODERATOR;
  await expect(changePlayerBan(1, 2, { banned: true, reason: "Spam" })).rejects.toMatchObject({ status: Status.FORBIDDEN });
  expect(player.banned).toBe(false);
  expect(deleteToken).not.toHaveBeenCalled();
});

test("unban preserves the ban if the previous chat token cannot be revoked", async () => {
  player.banned = true;
  deleteToken.mockImplementationOnce(async () => { throw new Error("Redis unavailable"); });
  await expect(changePlayerBan(1, 2, { banned: false })).rejects.toThrow("Redis unavailable");
  expect(player.banned).toBe(true);
  expect(player.website_session_version).toBe(0);
});
