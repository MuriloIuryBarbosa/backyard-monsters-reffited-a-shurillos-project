import { AttackLogs } from "../../database/models/attacklogs.model.js";
import { BaseType } from "../../enums/Base.js";
import { postgres } from "../../server.js";
import { RESOURCE_KEYS } from "../base/updateResources.js";

const pageSize = 25;

export async function launcherAttackHistory(userId: number, direction: "received" | "sent", page: number) {
  const received = direction === "received";
  const rows = await postgres.em.find(AttackLogs, {
    type: { $in: [BaseType.MAIN, BaseType.OUTPOST, BaseType.INFERNO] },
    ...(received
      ? { defender_userid: userId, attacker_userid: { $ne: userId } }
      : { attacker_userid: userId, defender_userid: { $ne: userId } }),
  }, {
    fields: ["id", "attacker_username", "defender_username", "type", "x", "y", "attacktime", "loot", "pvp_loot_total"],
    orderBy: { attacktime: "DESC", id: "DESC" },
    limit: pageSize + 1,
    offset: (page - 1) * pageSize,
  });

  return {
    page,
    hasMore: rows.length > pageSize,
    attacks: rows.slice(0, pageSize).map(log => {
      const resources = log.loot as AttackLogs["loot"];
      return {
        opponent: received ? log.attacker_username : log.defender_username,
        yardType: log.type,
        x: log.x ?? null,
        y: log.y ?? null,
        startedAt: Math.floor(log.attacktime.getTime() / 1000),
        loot: Number(log.pvp_loot_total) > 0 ? {
          total: log.pvp_loot_total,
          resources: RESOURCE_KEYS.map(key => Number(resources?.[key] ?? 0)),
        } : null,
      };
    }),
  };
}
