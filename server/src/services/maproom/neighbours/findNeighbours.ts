import { raw, type QueryOrderMap } from "@mikro-orm/core";
import type { NeighbourAttackType } from "../../../database/models/neighbourattack.model.js";
import { NeighbourCandidate } from "../../../database/models/neighbourcandidate.view.js";
import { postgres } from "../../../server.js";
import { NEIGHBOUR_INACTIVE_DAYS, NEIGHBOUR_LEVEL_RANGE, NEIGHBOUR_SOFT_CAP } from "../../../config/NeighbourConfig.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";

interface FindNeighbours {
  userId: number;
  userLevel: number;
  neighbourIds: number[];
  limit: number;
  type: NeighbourAttackType;
  allowDistant?: boolean;
}

/**
 * Finds players to make a player's neighbours: recently played, within level range,
 * not already on their map, and with room left on their own.
 *
 * Players with the fewest neighbours come first, so new and thin maps fill
 * before full ones are added to, then whoever played most recently.
 *
 * @param {FindNeighbours} options - Search options
 * @param {number} options.userId - The player being found neighbours
 * @param {number} options.userLevel - Their level, the centre of the range
 * @param {number[]} options.neighbourIds - Players already on their map
 * @param {number} options.limit - How many to find at most
 * @param {NeighbourAttackType} options.type - Which map to search
 * @param {boolean} [options.allowDistant] - On an empty map, look for the closest active player regardless of level
 * @returns {Promise<number[]>} Their user ids, most room first
 */
export const findNeighbours = async ({ userId, userLevel, neighbourIds, limit, type, allowDistant = false }: FindNeighbours): Promise<number[]> => {
  const activeSince = getCurrentDateTime() - NEIGHBOUR_INACTIVE_DAYS * 24 * 60 * 60;
  const level = {
    $gte: userLevel - NEIGHBOUR_LEVEL_RANGE,
    $lte: userLevel + NEIGHBOUR_LEVEL_RANGE,
  };

  const where = {
    type,
    userid: { $nin: [userId, ...neighbourIds] },
    ...(!allowDistant && { level }),
    savetime: { $gte: activeSince },
    neighbours: { $lt: NEIGHBOUR_SOFT_CAP },
  };

  const orderBy: QueryOrderMap<NeighbourCandidate>[] = [{ neighbours: "ASC", savetime: "DESC" }];
  if (allowDistant) {
    orderBy.unshift({ [raw((alias) => `abs(${alias}.level - ?)`, [userLevel])]: "ASC" });
  }

  const candidates = await postgres.em.find(NeighbourCandidate, where, { fields: ["userid"], limit, orderBy });

  return candidates.map((candidate) => candidate.userid);
};
