import { BaseType } from "../../enums/Base.js";
import { CHAT_ENABLED } from "../../config/ChatConfig.js";
import { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import { FilterFrontendKeys } from "../../utils/FrontendKey.js";
import { getOutpostOwnerSave } from "./getOutpostOwnerSave.js";
import { visibleCredits } from "../user/shinyLock.js";
import { hasCompletedFanQuest, mergeFanQuest } from "./fanQuest.js";
import { countUnreadMessage } from "../mail/countUnreadMessage.js";

type OwnerSave = Pick<Save, "resources">;

/**
 * State that belongs to the player rather than to any one of their yards. Served from
 * the main save whenever a player looks at a base they own, so an outpost reports the
 * same credits, resources and progress as the main yard rather than a stale copy.
 *
 * @param {User} user - The viewer, whose no-shiny setting decides what credits reads
 * @param {Save} userSave - The viewer's main yard save
 */
const mapOwnerState = (user: User, userSave: Save) => ({
  credits: visibleCredits(user, userSave.credits),
  // Completion and payment travel in quests and credits; never trigger the old Flash claim.
  fan: 0,
  resources: userSave.resources,
  lockerdata: userSave.lockerdata,
  academy: userSave.academy,
  outposts: userSave.outposts,
  quests: mergeFanQuest(userSave.quests, hasCompletedFanQuest(userSave)),
  stats: userSave.stats,
  points: userSave.points,
  basevalue: userSave.basevalue,
  buildingresources: userSave.buildingresources,
  rewards: userSave.rewards,
  homebase: userSave.homebase,
});

/**
 * Resolves the outpost owner, then shapes the save for the client.
 *
 * @param {Save} save - The save being sent
 * @param {User} user - The requesting user, who may or may not own it
 * @returns {Promise<Partial<Save>>} The frontend-visible fields
 */
export const mapSaveData = async (save: Save, user: User): Promise<Partial<Save>> => {
  const ownerSave = await getOutpostOwnerSave(save, user);
  const filteredSave = buildSaveData(save, user, ownerSave);
  filteredSave.unreadmessages = await countUnreadMessage(user.userid);

  return filteredSave;
};

/**
 * Shapes a save for the client.
 *
 * The single place a Save is shaped for the wire. Resources of another player's
 * outpost come from its owner, while credits always belong to the requesting player.
 *
 * Call this directly only when the owner save is already in hand; otherwise use
 * mapSaveData, which resolves it first.
 *
 * @param {Save} save - The save being sent
 * @param {User} user - The requesting user, who may or may not own it
 * @param {OwnerSave | null} ownerSave - The owner's main save when `save` is an outpost, null otherwise
 * @returns {Partial<Save>} The frontend-visible fields
 */
export const buildSaveData = (save: Save, user: User, ownerSave: OwnerSave | null): Partial<Save> => {
  if (!user.save) throw new Error("Cannot build save data without the requesting player's main save");
  const filteredSave = FilterFrontendKeys(save);

  if (!CHAT_ENABLED) {
    filteredSave.chatenabled = 0;
    delete filteredSave.chatservers;
  }

  // The client switches into MR2 on any load with usemap set and never switches back,
  // so it must describe the viewer's map room, not that of whoever owns the yard.
  if (save.type !== BaseType.INFERNO) filteredSave.usemap = user.save.usemap;

  const isOwner = save.type !== BaseType.INFERNO && save.userid === user.userid;

  if (isOwner) return Object.assign(filteredSave, mapOwnerState(user, user.save));

  if (ownerSave) filteredSave.resources = ownerSave.resources;

  filteredSave.credits = visibleCredits(user, user.save.credits);

  return filteredSave;
};
