import { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { postgres, redis } from "../../server.js";
import { calculateBaseLevel } from "../base/calculateBaseLevel.js";

const rankingPageSize = 25;
const presenceCacheKey = "launcher:presence";
const playerNameOrder = new Intl.Collator("pt-BR", { sensitivity: "base" });
type Presence = { registered: number; players: string[] };

const onlinePlayerNames = async (): Promise<string[]> => {
  const online = new Set<number>();
  let cursor = "0";
  do {
    const [next, keys] = await redis.send("SCAN", [cursor, "MATCH", "last-seen:*:*", "COUNT", "200"]) as [string, string[]];
    for (const key of keys) {
      const player = /^last-seen:(?:main|inferno):([1-9][0-9]*)$/.exec(key);
      if (player) online.add(Number(player[1]));
    }
    cursor = next;
  } while (cursor !== "0");
  if (!online.size) return [];
  const players = await postgres.em.find(User, {
    userid: { $in: [...online] }, archived_at: null, banned: false,
  }, { fields: ["username"] });
  return players.map(({ username }) => username).sort(playerNameOrder.compare);
};

export const launcherPresence = async (): Promise<Presence> => {
  const cached = await redis.get(presenceCacheKey);
  if (cached) return JSON.parse(cached) as Presence;

  const [registered, players] = await Promise.all([
    postgres.em.count(User, { archived_at: null }),
    onlinePlayerNames(),
  ]);
  const presence = { registered, players };
  await redis.setex(presenceCacheKey, 30, JSON.stringify(presence));
  return presence;
};

export const launcherOverview = async () => {
  const { registered, players } = await launcherPresence();
  return { registered, online: players.length };
};

type RankingRow = { id: number; username: string; points: string; basevalue: string; mapVersion: number };

export const launcherRanking = async (page: number) => {
  const offset = (page - 1) * rankingPageSize;
  // Level thresholds increase with empire points. Sort by those points before
  // paginating, then use the same level calculation as the game for display.
  const rows = await postgres.em.getConnection().execute<RankingRow[]>(`
    SELECT u.userid AS id, u.username, s.points, s.basevalue, s.mapversion AS "mapVersion"
    FROM bym."user" u
    JOIN bym.save s ON s.basesaveid = u.save_basesaveid AND s.type = ?
    WHERE u.archived_at IS NULL AND NOT u.banned
    ORDER BY (
      CASE WHEN s.points ~ '^[+-]{0,1}[0-9]+([.][0-9]+){0,1}$' AND length(s.points) <= 100
        AND s.basevalue ~ '^[+-]{0,1}[0-9]+([.][0-9]+){0,1}$' AND length(s.basevalue) <= 100
        THEN s.points::numeric + s.basevalue::numeric ELSE 0 END
    ) DESC, u.userid ASC
    LIMIT ? OFFSET ?
  `, [BaseType.MAIN, rankingPageSize + 1, offset]);
  return {
    page,
    hasMore: rows.length > rankingPageSize,
    players: rows.slice(0, rankingPageSize).map((row, index) => ({
      position: offset + index + 1,
      id: row.id,
      username: row.username,
      level: calculateBaseLevel(row.points, row.basevalue),
      mapVersion: row.mapVersion,
    })),
  };
};

type RaidRankingRow = { id: number; username: string; resources: string; attacks: number; mapVersion: number | null };

export const launcherAttackRanking = async (page: number, category: "stolen" | "lost") => {
  const offset = (page - 1) * rankingPageSize;
  const playerColumn = category === "stolen" ? "attacker_userid" : "defender_userid";
  const rows = await postgres.em.getConnection().execute<RaidRankingRow[]>(`
    SELECT u.userid AS id, u.username, SUM(l.pvp_loot_total)::text AS resources, COUNT(*)::int AS attacks,
      s.mapversion AS "mapVersion"
    FROM bym.attack_logs l JOIN bym."user" u ON u.userid = l.${playerColumn}
    LEFT JOIN bym.save s ON s.basesaveid = u.save_basesaveid AND s.type = ?
    WHERE l.pvp_loot_total > 0 AND l.type IN (?, ?, ?) AND l.attacker_userid <> l.defender_userid
      AND u.archived_at IS NULL AND NOT u.banned
    GROUP BY u.userid, u.username, s.mapversion
    ORDER BY SUM(l.pvp_loot_total) DESC, u.userid ASC
    LIMIT ? OFFSET ?
  `, [BaseType.MAIN, BaseType.MAIN, BaseType.OUTPOST, BaseType.INFERNO, rankingPageSize + 1, offset]);
  return { page, hasMore: rows.length > rankingPageSize,
    players: rows.slice(0, rankingPageSize).map((row, index) => ({ ...row, position: offset + index + 1 })) };
};
