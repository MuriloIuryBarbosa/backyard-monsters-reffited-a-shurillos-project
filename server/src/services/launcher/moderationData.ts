import { BaseType } from "../../enums/Base.js";
import { ServerRole } from "../../database/models/user.model.js";
import { postgres } from "../../server.js";

const pageSize = 25;
const yardTypes = [BaseType.MAIN, BaseType.OUTPOST, BaseType.INFERNO] as const;

export const moderationDatabaseOverview = async () => {
  const db = postgres.em.getConnection();
  const [[accounts], [yards], [gifts]] = await Promise.all([
    db.execute<{ registered: number; archived: number; banned: number; moderators: number }[]>(`
      SELECT count(*)::int AS registered, count(*) FILTER (WHERE archived_at IS NOT NULL)::int AS archived,
        count(*) FILTER (WHERE banned AND archived_at IS NULL)::int AS banned,
        count(*) FILTER (WHERE server_role = ? AND archived_at IS NULL AND NOT banned)::int AS moderators
      FROM bym."user"
    `, [ServerRole.MODERATOR]),
    db.execute<{ main: number; outposts: number; inferno: number }[]>(`
      SELECT count(*) FILTER (WHERE type = ?)::int AS main,
        count(*) FILTER (WHERE type = ?)::int AS outposts,
        count(*) FILTER (WHERE type = ?)::int AS inferno
      FROM bym.save WHERE type IN (?, ?, ?)
    `, [...yardTypes, ...yardTypes]),
    db.execute<{ sent: number; claimed: number }[]>(`
      SELECT count(*)::int AS sent, count(claimed_at)::int AS claimed FROM bym.gift
    `),
  ]);
  return { accounts, yards, gifts };
};

export const moderationYards = async (page: number) => {
  const rows = await postgres.em.getConnection().execute<{
    id: string; owner: string; type: BaseType; level: number; mapVersion: number; savedAt: number;
  }[]>(`
    SELECT s.baseid AS id, u.username AS owner, s.type, s.level, s.mapversion AS "mapVersion",
       s.savetime AS "savedAt"
    FROM bym.save s INNER JOIN bym."user" u ON u.userid = s.userid
    WHERE s.type IN (?, ?, ?)
    ORDER BY s.basesaveid DESC LIMIT ? OFFSET ?
  `, [...yardTypes, pageSize + 1, (page - 1) * pageSize]);
  return { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
};

export const moderationGifts = async (page: number) => {
  const rows = await postgres.em.getConnection().execute<{
    id: number; sender: string; recipient: string; sentAt: Date; claimedAt: Date | null;
  }[]>(`
    SELECT g.id, sender.username AS sender, recipient.username AS recipient,
      g.created_at AS "sentAt", g.claimed_at AS "claimedAt"
    FROM bym.gift g
      INNER JOIN bym."user" sender ON sender.userid = g.sender_id
      INNER JOIN bym."user" recipient ON recipient.userid = g.recipient_id
    ORDER BY g.id DESC LIMIT ? OFFSET ?
  `, [pageSize + 1, (page - 1) * pageSize]);
  return { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
};
