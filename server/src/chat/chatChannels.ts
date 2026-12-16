import { ALLIANCE_CHANNEL_PREFIX, GLOBAL_CHAT_CHANNEL, LEGACY_GLOBAL_CHAT_CHANNELS } from "../config/ChatConfig.js";
import { redis } from "../server.js";

/**
 * Returns the channel key for an alliance's private chat.
 *
 * @param {number} allianceId - The alliance the channel belongs to.
 * @returns {string} The channel key.
 */
export const allianceChannelKey = (allianceId: number) => `${ALLIANCE_CHANNEL_PREFIX}${allianceId}`;

const GLOBAL_CHANNEL_NAMES = new Set<string>([GLOBAL_CHAT_CHANNEL, ...LEGACY_GLOBAL_CHAT_CHANNELS]);

export const resolveGlobalChannel = (channel: string): string | null =>
  GLOBAL_CHANNEL_NAMES.has(channel) ? GLOBAL_CHAT_CHANNEL : null;

/**
 * Returns the Redis key used to store a player's chat authentication token.
 *
 * @param {number} userId - The player's user ID.
 * @returns {string} The Redis key for the player's chat token.
 */
export const chatTokenKey = (userId: number) => `chat-token:${userId}`;

/**
 * Returns the Redis key holding the set of user IDs a player has ignored.
 *
 * @param {number} userId - The player's user ID.
 * @returns {string} The Redis key for the player's ignore list.
 */
export const chatIgnoreKey = (userId: number) => `chat-ignore:${userId}`;

/**
 * Returns the player's existing chat token from Redis, creating and caching one if absent.
 * Tokens expire after 24 hours.
 *
 * @param {number} userId - The player's user ID.
 * @returns {Promise<string>} The player's chat authentication token.
 */
export const getOrCreateChatToken = async (userId: number): Promise<string> => {
  const token = crypto.randomUUID();
  return (await redis.set(chatTokenKey(userId), token, "EX", "86400", "NX", "GET")) ?? token;
};
