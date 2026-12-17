import { expect, mock, test } from "bun:test";
import { ServerRole } from "../src/database/models/user.model.js";

type StreamEntry = [string, [string, string]];
const entries: StreamEntry[] = [];
const operations = new Set<string>();

mock.module("../src/server.js", () => ({
  postgres: {},
  redis: {
    async send(command: string, args: string[]) {
      if (command === "EVAL") {
        const [, , key, operationKey, limit, payload, , channel] = args;
        expect(key).toBe("history:chat:community");
        expect(channel).toBe("chat:community");
        if (operations.has(operationKey)) return 0;
        operations.add(operationKey);
        entries.push([`${Date.now()}-${entries.length}`, ["message", payload]]);
        if (entries.length > Number(limit)) entries.shift();
        return 1;
      }
      if (command === "XREVRANGE") return [...entries].reverse();
      if (command === "XRANGE") {
        const start = entries.findIndex(([id]) => `(${id}` === args[1]);
        return entries.slice(start + 1);
      }
      throw new Error(`Unexpected Redis command ${command}`);
    },
  },
}));

const { chatPost, notifyCommunityChat, readCommunityChat, sendCommunityMessage } = await import("../src/chat/communityChat.js");

const player = { userid: 5, username: "Jogador", server_role: ServerRole.PLAYER, can_manage_roles: false };
const moderator = { userid: 8, username: "Mod", server_role: ServerRole.MODERATOR, can_manage_roles: false };
const administrator = { userid: 9, username: "Admin", server_role: ServerRole.MODERATOR, can_manage_roles: true };

test("the website and launcher receive the same new messages with server-assigned roles", async () => {
  const controller = new AbortController();
  const initial = await readCommunityChat(undefined, controller.signal);
  const fromWebsite = readCommunityChat(initial.cursor, controller.signal);
  const fromLauncher = readCommunityChat(initial.cursor, controller.signal);
  const welcome = { message: "Oi, quintais!", operationId: crypto.randomUUID() };

  try {
    await sendCommunityMessage(moderator, welcome);
    await sendCommunityMessage(moderator, welcome);
    await sendCommunityMessage(administrator, { message: "Boa noite!", operationId: crypto.randomUUID() });
    await sendCommunityMessage(player, { message: "  Estou\n aqui!  ".trim(), operationId: crypto.randomUUID() });
    notifyCommunityChat();

    const results = await Promise.all([fromWebsite, fromLauncher]);
    expect(results[0]).toEqual(results[1]);
    expect(results[0].messages).toEqual([
      expect.objectContaining({ username: "Mod", role: "moderator", text: "Oi, quintais!" }),
      expect.objectContaining({ username: "Admin", role: "admin", text: "Boa noite!" }),
      expect.objectContaining({ username: "Jogador", role: "player", text: "Estou aqui!" }),
    ]);
    expect(await readCommunityChat(undefined, controller.signal)).toEqual(results[0]);

    const pending = readCommunityChat(results[0].cursor, controller.signal);
    controller.abort();
    expect(await pending).toEqual({ cursor: results[0].cursor, messages: [] });
  } finally {
    controller.abort();
  }
});

test("chat posts accept only the message and an operation ID", () => {
  const post = { message: "Oi", operationId: crypto.randomUUID() };
  expect(chatPost.safeParse(post).success).toBe(true);
  expect(chatPost.safeParse({ ...post, role: "admin", username: "Equipe" }).success).toBe(false);
  expect(chatPost.safeParse({ ...post, message: " ".repeat(50) }).success).toBe(false);
  expect(chatPost.safeParse({ ...post, message: "x".repeat(201) }).success).toBe(false);
});
