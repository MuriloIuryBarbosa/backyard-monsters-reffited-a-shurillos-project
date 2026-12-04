import type { Save } from "../../database/models/save.model.js";
import type { JsonObject } from "../../types/JsonObject.js";

export const VERIFIED_TIKTOK_FAN = 2;
export const FAN_QUEST_REWARD = 50;

function storedObject(value: unknown): JsonObject {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
}

export function hasCompletedFanQuest(save?: Pick<Save, "fan" | "quests" | "storedata"> | null): boolean {
  return save?.fan === VERIFIED_TIKTOK_FAN || String(storedObject(save?.quests).FAN) === "2" ||
    Number(storedObject(save?.storedata).QFAN?.q) > 0;
}

export function mergeFanQuest(quests: unknown, completed: boolean): JsonObject {
  const progress = { ...storedObject(quests) };
  for (const id of Object.keys(progress)) {
    if (id.toUpperCase() === "FAN") delete progress[id];
  }
  if (completed) progress.FAN = 2;
  return progress;
}
