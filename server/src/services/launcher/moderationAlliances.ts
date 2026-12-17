import z from "zod";

import { AllianceRole } from "../../enums/Alliance.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { postgres } from "../../server.js";
import { escapeLike } from "../../utils/escapeLike.js";

const pageSize = 25;

type Table = {
  columns: readonly [heading: string, expression: string][];
  from: string;
  order: string;
  searchBy?: readonly [allianceId: string, allianceName: string][];
  filter?: string;
};

// Earlier migrations stored UTC as timestamp without time zone.
const utcDate = (expression: string) => `to_char(
  CASE WHEN pg_typeof(${expression}) = 'timestamptz'::regtype
    THEN (${expression})::timestamptz AT TIME ZONE 'UTC'
    ELSE (${expression})::timestamp END,
  'YYYY-MM-DD HH24:MI:SS')`;

const tables = {
  alliances: {
    columns: [
      ["ID", "a.id"], ["Aliança", "a.name"], ["Descrição", "a.description"], ["Emblema", "a.image"],
      ["ID do líder", "a.leader_userid"], ["Líder registrado", "a.leader_name"], ["Nome atual do líder", "leader.username"],
      ["Mapa", "a.map_version"], ["Mundo", "w.name"], ["ID do mundo", "a.world_id"], ["Criada (UTC)", utcDate("a.created_at")],
      ["Verificação", `NULLIF(concat_ws(' · ',
        CASE WHEN w.uuid IS NULL THEN 'Mundo ausente'
          WHEN w.map_version <> a.map_version THEN 'Mapa divergente' END,
        CASE WHEN leader.alliance_id IS DISTINCT FROM a.id OR leader.alliance_role IS DISTINCT FROM '${AllianceRole.LEADER}'
          THEN 'Vínculo do líder divergente' END,
        CASE WHEN leader.userid IS NOT NULL AND leader.username <> a.leader_name THEN 'Nome do líder divergente' END
      ), '')`],
    ],
    from: `bym.alliance a
      LEFT JOIN bym.world w ON w.uuid = a.world_id
      LEFT JOIN bym."user" leader ON leader.userid = a.leader_userid`,
    order: "a.id DESC",
  },
  members: {
    columns: [
      ["ID do jogador", "u.userid"], ["Jogador", "u.username"], ["ID da aliança", "u.alliance_id"], ["Aliança", "a.name"],
      ["Papel", "u.alliance_role"], ["Mapa do quintal", "s.mapversion"], ["Mundo do quintal", "s.worldid"],
      ["Conta", "CASE WHEN u.archived_at IS NOT NULL THEN 'Arquivada' WHEN u.banned THEN 'Banida' ELSE 'Ativa' END"],
      ["Verificação", `NULLIF(concat_ws(' · ',
        CASE WHEN a.id IS NULL THEN 'Aliança ausente'
          WHEN u.alliance_role IS NULL OR u.alliance_role NOT IN ('${AllianceRole.LEADER}', '${AllianceRole.MEMBER}')
            THEN 'Papel inválido'
          WHEN (u.userid = a.leader_userid) <> (u.alliance_role = '${AllianceRole.LEADER}') THEN 'Papel divergente' END,
        CASE WHEN a.id IS NOT NULL THEN
          CASE WHEN w.uuid IS NULL THEN 'Quintal sem mundo válido'
            WHEN s.mapversion IS DISTINCT FROM w.map_version OR w.map_version <> a.map_version THEN 'Mapa divergente'
            WHEN a.map_version = ${MapRoomVersion.V2} AND s.worldid <> a.world_id THEN 'Fora do mundo da aliança' END END
      ), '')`],
    ],
    from: `bym."user" u LEFT JOIN bym.alliance a ON a.id = u.alliance_id
      LEFT JOIN bym.save s ON s.basesaveid = u.save_basesaveid AND s.type = 'main'
      LEFT JOIN bym.world w ON w.uuid = s.worldid`,
    filter: "(u.alliance_id IS NOT NULL OR u.alliance_role IS NOT NULL)",
    order: "u.alliance_id NULLS LAST, u.userid",
    searchBy: [["u.alliance_id", "a.name"]],
  },
  stats: {
    columns: [
      ["ID da aliança", "s.alliance_id"], ["Aliança", "a.name"], ["Mapa", "a.map_version"],
      ["Membros", "s.member_count"], ["Pontos de império", "s.empire_points::text"],
      ["Posição no mundo", "s.world_rank"], ["Posição no mapa", "s.global_rank"],
      ["Posição no servidor", "to_jsonb(s)->>'server_rank'"],
    ],
    from: "bym.alliance_stats s JOIN bym.alliance a ON a.id = s.alliance_id",
    order: "s.empire_points DESC, s.alliance_id",
  },
  invites: {
    columns: [
      ["ID", "i.id"], ["ID da aliança", "i.alliance_id"], ["Aliança", "a.name"],
      ["ID do jogador", "i.user_id"], ["Jogador", "u.username"], ["Tipo", "i.type"], ["Estado", "i.status"],
      ["Criado (UTC)", utcDate("i.created_at")], ["Atualizado (UTC)", utcDate("i.updated_at")],
    ],
    from: `bym.alliance_invite i LEFT JOIN bym.alliance a ON a.id = i.alliance_id
      LEFT JOIN bym."user" u ON u.userid = i.user_id`,
    order: "i.id DESC",
    searchBy: [["i.alliance_id", "a.name"]],
  },
  relationships: {
    columns: [
      ["ID de origem", "r.alliance_id"], ["Aliança de origem", "a.name"], ["ID de destino", "r.target_alliance_id"],
      ["Aliança de destino", "target.name"], ["Relação (-1 / 0 / 1)", "r.relationship"], ["Atualizada (UTC)", utcDate("r.updated_at")],
    ],
    from: `bym.alliance_relationship r LEFT JOIN bym.alliance a ON a.id = r.alliance_id
      LEFT JOIN bym.alliance target ON target.id = r.target_alliance_id`,
    order: "r.updated_at DESC, r.alliance_id, r.target_alliance_id",
    searchBy: [["r.alliance_id", "a.name"], ["r.target_alliance_id", "target.name"]],
  },
  powerups: {
    columns: [
      ["ID da aliança", "p.alliance_id"], ["Aliança", "a.name"], ["Poder", "p.powerup"],
      ["Ativo", "CASE WHEN p.active THEN 'Sim' ELSE 'Não' END"],
      ["Término (UTC)", utcDate("CASE WHEN p.end_time > 0 THEN to_timestamp(p.end_time) END")],
      ["Atualizado (UTC)", utcDate("p.updated_at")],
    ],
    from: "bym.alliance_powerup p LEFT JOIN bym.alliance a ON a.id = p.alliance_id",
    order: "p.updated_at DESC, p.alliance_id, p.powerup",
    searchBy: [["p.alliance_id", "a.name"]],
  },
  messages: {
    columns: [
      ["ID", "m.id::text"], ["ID da aliança", "m.alliance_id"], ["Aliança", "a.name"],
      ["ID do autor", "m.user_id"], ["Autor", "u.username"], ["Tipo", "m.message_type"],
      ["ID da aliança citada", "m.target_alliance_id"], ["Aliança citada", "target.name"], ["Data (UTC)", utcDate("m.created_at")],
    ],
    from: `bym.alliance_message m LEFT JOIN bym.alliance a ON a.id = m.alliance_id
      LEFT JOIN bym."user" u ON u.userid = m.user_id LEFT JOIN bym.alliance target ON target.id = m.target_alliance_id`,
    order: "m.id DESC",
    searchBy: [["m.alliance_id", "a.name"], ["m.target_alliance_id", "target.name"]],
  },
} satisfies Record<string, Table>;

type TableName = keyof typeof tables;
export const moderationAllianceTable = z.enum(Object.keys(tables) as TableName[]).default("alliances");

export const moderationAlliances = async (tableName: TableName, page: number, search: string) => {
  const table: Table = tables[tableName];
  const conditions = table.filter ? [table.filter] : [];
  const params: (string | number)[] = [];
  if (search) {
    const pattern = `%${escapeLike(search)}%`;
    const allianceId = /^\d{1,10}$/.test(search) && Number(search) <= 2147483647 ? Number(search) : null;
    const clauses = (table.searchBy ?? [["a.id", "a.name"]]).map(([id, name]) => {
      params.push(pattern);
      if (allianceId === null) return `${name} ILIKE ?`;
      params.push(allianceId);
      return `${name} ILIKE ? OR ${id} = ?`;
    });
    conditions.push(`(${clauses.join(" OR ")})`);
  }

  const fields = table.columns.map(([, expression], index) => `${expression} AS column_${index}`);
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const values = await postgres.em.getConnection().execute<Record<string, string | number | null>[]>(`
    SELECT ${fields.join(", ")}
    FROM ${table.from} ${where}
    ORDER BY ${table.order} LIMIT ? OFFSET ?
  `, [...params, pageSize + 1, (page - 1) * pageSize]);

  return {
    columns: table.columns.map(([heading]) => heading),
    rows: values.slice(0, pageSize).map((row) => table.columns.map((_, index) => {
      const value = row[`column_${index}`];
      return value == null ? null : String(value);
    })),
    hasMore: values.length > pageSize,
  };
};
