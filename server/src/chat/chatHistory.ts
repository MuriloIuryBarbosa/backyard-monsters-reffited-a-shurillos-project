import { GLOBAL_CHAT_CHANNEL, LEGACY_GLOBAL_CHAT_CHANNELS } from "../config/ChatConfig.js";
import { AllianceMessageType } from "../enums/Alliance.js";
import { redis } from "../server.js";
import type { HistoryEntry } from "./chatProtocol.js";

const HISTORY_KEY = (channel: string) => `history:${channel}`;

const MAX_HISTORY = 100;
const HISTORY_TTL_SECONDS = 2592000;

/**
 * Appends a message to the global chat window, capping it at MAX_HISTORY entries.
 * The TTL is refreshed on every push so the window expires 30 days after the last message.
 *
 * Alliance feeds do not come through here - they are a record in Postgres rather than a
 * rolling window, and are read and written through the alliance messages service.
 *
 * @param {HistoryEntry} entry - The message entry to store.
 */
export const pushMessage = async (entry: HistoryEntry) => {
  const key = HISTORY_KEY(GLOBAL_CHAT_CHANNEL);

  await redis.lpush(key, JSON.stringify(entry));

  await Promise.all([
    redis.ltrim(key, 0, MAX_HISTORY - 1),
    redis.expire(key, HISTORY_TTL_SECONDS),
  ]);
};

/**
 * Returns the recent public history, including entries from the old map rooms.
 *
 * @returns {Promise<HistoryEntry[]>} Ordered array of history entries.
 */
export const getHistory = async (): Promise<HistoryEntry[]> => {
  const entries = await redis.lrange(HISTORY_KEY(GLOBAL_CHAT_CHANNEL), 0, MAX_HISTORY - 1);

  if (entries.length < MAX_HISTORY) {
    const legacyEntries = await Promise.all(LEGACY_GLOBAL_CHAT_CHANNELS.map((channel) =>
      redis.lrange(HISTORY_KEY(channel), 0, MAX_HISTORY - 1),
    ));
    entries.push(...legacyEntries.flat());
  }

  return entries
    .map((entry): HistoryEntry => ({ messageType: AllianceMessageType.MESSAGE, ...JSON.parse(entry) }))
    .sort((first, second) => second.ts - first.ts)
    .slice(0, MAX_HISTORY)
    .reverse();
};
