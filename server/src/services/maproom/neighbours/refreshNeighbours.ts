import type { NeighbourAttackType } from "../../../database/models/neighbourattack.model.js";
import { Save } from "../../../database/models/save.model.js";
import { postgres } from "../../../server.js";
import { BaseType } from "../../../enums/Base.js";
import { MapRoomVersion } from "../../../enums/MapRoom.js";
import { calculateBaseLevel } from "../../base/calculateBaseLevel.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { getRecentOpponentIds } from "../attackHistory.js";
import { addNeighbours, removeNeighbours } from "./neighbours.js";
import { findNeighbours } from "./findNeighbours.js";
import { addFriendNeighbours } from "./addFriendNeighbours.js";
import {
  NEIGHBOUR_DROP_LEVEL_RANGE,
  NEIGHBOUR_INACTIVE_DAYS,
  NEIGHBOUR_SOFT_CAP,
  NEIGHBOUR_TARGET,
} from "../../../config/NeighbourConfig.js";

interface RefreshNeighbours {
  userId: number;
  save: Pick<Save, "points" | "basevalue">;
  neighbourIds: number[];
  friendIds: Set<number>;
  type: NeighbourAttackType;
}

interface RemoveIneligible {
  userId: number;
  userLevel: number;
  neighbourIds: number[];
  friendIds: Set<number>;
  type: NeighbourAttackType;
}

const NEIGHBOUR_SAVE_FIELDS = ["userid", "points", "basevalue", "savetime"] as const;

/**
 * Tidies a player's map and tops it up.
 *
 * Removes neighbours who no longer belong on it, adds any friends who are
 * missing, then adds new players until the map is back at its target size.
 * Friends are only added on Map Room 1; the Inferno map has no friend system.
 *
 * @param {RefreshNeighbours} options - Refresh options
 * @param {number} options.userId - The player whose map is being refreshed
 * @param {Pick<Save, "points" | "basevalue">} options.save - Their save on that map, for their level
 * @param {number[]} options.neighbourIds - Everyone on their map now
 * @param {Set<number>} options.friendIds - Their friends
 * @param {NeighbourAttackType} options.type - Which map is being refreshed
 * @returns {Promise<number[]>} Everyone on their map afterwards
 */
export const refreshNeighbours = async ({ userId, save, neighbourIds, friendIds, type }: RefreshNeighbours): Promise<number[]> => {
  const userLevel = calculateBaseLevel(save.points, save.basevalue);
  const isOverworld = type === BaseType.MAIN;

  const { kept, distant } = await removeIneligible({ userId, userLevel, neighbourIds, friendIds, type });
  const friends = isOverworld ? await addFriendNeighbours(userId, userLevel, kept, friendIds) : [];
  
  const current = [...friends, ...kept];
  const shortfall = NEIGHBOUR_TARGET - current.length;

  const found = shortfall > 0
    ? await findNeighbours({ userId, userLevel, neighbourIds: current, limit: shortfall, type })
    : [];

  // An otherwise empty overworld map can show one active player outside the normal range.
  const needsFallback = isOverworld && current.length === 0 && found.length === 0;
  const existingFallback = needsFallback ? distant[0]?.id : undefined;
  if (needsFallback && existingFallback === undefined) {
    const fallback = await findNeighbours({ userId, userLevel, neighbourIds: [], limit: 1, type, allowDistant: true });
    found.push(...fallback);
  }

  await addNeighbours(userId, found, type);
  const toUnlink = distant.filter(({ id }) => id !== existingFallback).map(({ id }) => id);
  await removeNeighbours(userId, toUnlink, type);

  return existingFallback === undefined ? [...found, ...current] : [existingFallback];
};

/**
 * Removes neighbours who have left the map or gone inactive. Distant overworld
 * neighbours can still fill an otherwise empty map. Recent opponents stay
 * regardless of level, friends stay when inactive, and excess links are trimmed.
 *
 * @param {RemoveIneligible} options - Removal options
 * @param {number} options.userId - The player whose map is being checked
 * @param {number} options.userLevel - Their level, the centre of the range
 * @param {number[]} options.neighbourIds - Everyone on their map now
 * @param {Set<number>} options.friendIds - Their friends
 * @param {NeighbourAttackType} options.type - Which map is being checked
 * @returns The retained neighbours and candidates for an otherwise empty overworld map
 */
const removeIneligible = async ({ userId, userLevel, neighbourIds, friendIds, type }: RemoveIneligible) => {
  const isOverworld = type === BaseType.MAIN;

  const where = {
    type,
    userid: { $in: neighbourIds },
    ...(isOverworld && { mapversion: MapRoomVersion.V1 }),
  };

  const [neighbourSaves, opponentIds] = await Promise.all([
    postgres.em.find(Save, where, { fields: NEIGHBOUR_SAVE_FIELDS }),
    getRecentOpponentIds(userId, type),
  ]);

  const saves = new Map(neighbourSaves.map((neighbourSave) => [neighbourSave.userid, neighbourSave]));
  const inactiveSince = getCurrentDateTime() - NEIGHBOUR_INACTIVE_DAYS * 24 * 60 * 60;

  const toRemove: number[] = [];
  const toKeep: number[] = [];
  const distant: { id: number; gap: number }[] = [];

  for (const neighbourId of neighbourIds) {
    const neighbourSave = saves.get(neighbourId);
    if (!neighbourSave) {
      toRemove.push(neighbourId);
      continue;
    }
    if (opponentIds.has(neighbourId)) {
      toKeep.push(neighbourId);
      continue;
    }

    const gap = Math.abs(calculateBaseLevel(neighbourSave.points, neighbourSave.basevalue) - userLevel);
    const isInactive = neighbourSave.savetime < inactiveSince && !friendIds.has(neighbourId);
    if (isInactive) toRemove.push(neighbourId);
    else if (gap <= NEIGHBOUR_DROP_LEVEL_RANGE) toKeep.push(neighbourId);
    else if (isOverworld && neighbourSave.savetime >= inactiveSince) distant.push({ id: neighbourId, gap });
    else toRemove.push(neighbourId);
  }

  const overCap = overCapNeighbours(toKeep, opponentIds, friendIds);
  
  toRemove.push(...overCap);
  await removeNeighbours(userId, toRemove, type);

  const removed = new Set(toRemove);

  return {
    kept: toKeep.filter((neighbourId) => !removed.has(neighbourId)),
    distant: distant.sort((a, b) => a.gap - b.gap),
  };
};

/**
 * The neighbours to remove from a map that is over the cap, longest-standing
 * first: the list arrives newest first, so the excess comes off the end.
 * Recent opponents and friends are never chosen, so they are the only way a
 * map stays over the cap.
 *
 * @param {number[]} neighbourIds - Everyone on the map, newest first
 * @param {Set<number>} opponentIds - Players attacked, or attacked by, recently
 * @param {Set<number>} friendIds - The player's friends
 * @returns {number[]} The neighbours to remove, empty when the map is within the cap
 */
const overCapNeighbours = (neighbourIds: number[], opponentIds: Set<number>, friendIds: Set<number>): number[] => {
  const excess = neighbourIds.length - NEIGHBOUR_SOFT_CAP;

  if (excess <= 0) return [];

  const removable = neighbourIds.filter((neighbourId) => !opponentIds.has(neighbourId) && !friendIds.has(neighbourId));

  return removable.slice(-excess);
};
