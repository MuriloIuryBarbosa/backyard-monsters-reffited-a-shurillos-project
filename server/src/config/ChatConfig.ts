export const CHAT_ENABLED = process.env.CHAT_ENABLED !== "false";

export const GLOBAL_CHAT_CHANNEL = "chat:global";
export const COMMUNITY_CHAT_CHANNEL = "chat:community";
export const LEGACY_GLOBAL_CHAT_CHANNELS = [
  "chat:mr1-global",
  "chat:mr2-global",
  "chat:mr3-global",
  "chat:inferno-global",
] as const;


export const ALLIANCE_CHANNEL_ALIAS = "alliance";

export const ALLIANCE_CHANNEL_PREFIX = "chat:alliance:";
