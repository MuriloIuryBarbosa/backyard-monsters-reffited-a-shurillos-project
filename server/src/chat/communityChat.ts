import { Filter as BadWords } from "bad-words";
import z from "zod";

import { COMMUNITY_CHAT_CHANNEL } from "../config/ChatConfig.js";
import { ServerRole, type User } from "../database/models/user.model.js";
import { redis } from "../server.js";

const STREAM_KEY = "history:chat:community";
const HISTORY_SIZE = "200";
const WAIT_MS = 10_000;
const SEND_RETRY_TTL_SECONDS = "300";
const filter = new BadWords();

export const chatCursor = z.string().regex(/^\d{1,16}-\d{1,16}$/).optional();
export const chatPost = z.strictObject({
  message: z.string().trim().min(1).max(200),
  operationId: z.uuid(),
});

interface ChatMessage {
  userId: number;
  username: string;
  role: "admin" | "moderator" | "player";
  text: string;
}

const waitingReaders = new Set<() => void>();

export const notifyCommunityChat = () => {
  for (const notify of waitingReaders) notify();
};

// Persist first, then wake the readers. The user-scoped operation key makes a retry safe.
const appendMessage = `
  if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
  redis.call('XADD', KEYS[1], 'MAXLEN', ARGV[1], '*', 'message', ARGV[2])
  redis.call('SET', KEYS[2], '1', 'EX', ARGV[3])
  redis.call('PUBLISH', ARGV[4], 'new')
  return 1
`;

export const sendCommunityMessage = async (user: Pick<User, "userid" | "username" | "server_role" | "can_manage_roles">,
  { message, operationId }: z.infer<typeof chatPost>) => {
  const text = filter.clean(message.replace(/\s+/g, " "));
  const role = user.server_role !== ServerRole.MODERATOR ? "player" : user.can_manage_roles ? "admin" : "moderator";
  const entry: ChatMessage = { userId: user.userid, username: user.username, role, text };
  await redis.send("EVAL", [appendMessage, "2", STREAM_KEY, `${STREAM_KEY}:${user.userid}:${operationId}`,
    HISTORY_SIZE, JSON.stringify(entry), SEND_RETRY_TTL_SECONDS, COMMUNITY_CHAT_CHANNEL]);
};

const readMessages = async (after?: string) => {
  const entries = await (after === undefined
    ? redis.send("XREVRANGE", [STREAM_KEY, "+", "-", "COUNT", HISTORY_SIZE])
    : redis.send("XRANGE", [STREAM_KEY, `(${after}`, "+", "COUNT", HISTORY_SIZE])) as [string, [string, string]][];

  if (after === undefined) entries.reverse();
  const messages = entries.map(([id, [, row]]) => ({
    ...(JSON.parse(row) as ChatMessage), id, sentAt: Number(id.split("-")[0]),
  }));
  return { messages, cursor: messages.at(-1)?.id ?? after ?? "0-0" };
};

export const readCommunityChat = async (after: string | undefined, signal: AbortSignal) => {
  if (after === undefined) return readMessages();

  const { promise, resolve } = Promise.withResolvers<void>();
  const notify = () => resolve();
  // Register before reading so a new post cannot slip in between the read and the wait.
  waitingReaders.add(notify);
  signal.addEventListener("abort", notify, { once: true });
  const timer = setTimeout(notify, WAIT_MS);
  try {
    const result = await readMessages(after);
    if (result.messages.length || signal.aborted) return result;
    await promise;
    return signal.aborted ? result : await readMessages(after);
  } finally {
    waitingReaders.delete(notify);
    signal.removeEventListener("abort", notify);
    clearTimeout(timer);
  }
};
