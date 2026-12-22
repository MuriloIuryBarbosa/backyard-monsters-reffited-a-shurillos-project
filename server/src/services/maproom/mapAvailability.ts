import { LockMode } from "@mikro-orm/core";
import type { Context, Next } from "koa";
import { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import { WorldMapCell } from "../../database/models/worldmapcell.model.js";
import { BaseType } from "../../enums/Base.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { SessionType } from "../../enums/SessionType.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { sessionTokenKey } from "../../middleware/auth.js";
import { postgres, redis } from "../../server.js";
import type { PostgresEM } from "../../types/PostgresEM.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { generateBaseId } from "../../utils/generateBaseId.js";
import { RESOURCE_CAPACITIES, RESOURCE_PRODUCTION_RATES } from "../../config/MapRoom3Config.js";
import { EnumYardType } from "../../enums/EnumYardType.js";
import { RESOURCE_KEYS } from "../base/updateResources.js";
import { isAttackActive } from "../base/isAttackActive.js";
import { overworldResourcesWithCapacity } from "../base/overworldStorage.js";
import { joinOrCreateWorld } from "./v2/joinOrCreateWorld.js";
import { invalidateWorldsCache } from "./knownWorlds.js";
import { invalidateWorldSnapshots } from "./v2/bulk/worldSnapshot.js";
import { invalidateAllianceSnapshot } from "./v2/bulk/allianceSnapshot.js";
import { MAP_POLICY_LOCK, mapActivityKey } from "./mapPolicyLock.js";
import { getEventSettings } from "../events/eventSettings.js";

type ParkedYard = { mapVersion: number; worldId: string; homeCellId: number; allianceId: number | null;
  allianceRole: string | null; state: { homebase: string[]; outposts: Save["outposts"]; buildingresources: Save["buildingresources"];
    bookmarks: User["bookmarks"]; cantmovetill: number | null; empiredestroyed: number }; parkedAt: number };

const conflict = (message: string): never => { throw new ClientSafeError({ status: Status.CONFLICT, message, data: {} }); };
export const map3DisabledError = () => new ClientSafeError({ status: Status.FORBIDDEN,
  message: "O Mapa 3 está temporariamente desativado. Use o Mapa 2.", data: {} });

export const isMap3Enabled = async () => (await getEventSettings()).map3Enabled !== false;

export const requireMap3Enabled = async (_ctx: Context, next: Next) => {
  if (!await isMap3Enabled()) throw map3DisabledError();
  await next();
};

export async function guardReservedTerritory(baseid: string, worldid: string | null | undefined, mapVersion: MapRoomVersion | undefined) {
  if (mapVersion === MapRoomVersion.V3 && !await isMap3Enabled()) throw map3DisabledError();
  if (!worldid || (mapVersion !== MapRoomVersion.V2 && mapVersion !== MapRoomVersion.V3)) return;
  const coordinates = /^(?:\d{8}|3\d{8})(\d{3})(\d{3})$/.exec(baseid);
  const position = coordinates && generateBaseId(worldid, Number(coordinates[1]), Number(coordinates[2]),
    mapVersion === MapRoomVersion.V3 ? mapVersion : undefined) === baseid
    ? [{ x: Number(coordinates[1]), y: Number(coordinates[2]) }] : [];
  if (await postgres.em.findOne(WorldMapCell, {
    world: worldid, map_version: mapVersion, suspended: true,
    $or: [{ baseid }, ...position],
  })) conflict("Este território está temporariamente reservado.");
}

export const parkedMapYard = async (em: PostgresEM, userId: number, mapVersion: number) => {
  const [yard] = await em.execute<ParkedYard[]>(`SELECT map_version AS "mapVersion", world_id AS "worldId",
    home_cell_id AS "homeCellId", alliance_id AS "allianceId", alliance_role AS "allianceRole", state,
    extract(epoch FROM parked_at)::float8 AS "parkedAt"
    FROM bym.map_parked_yard WHERE user_id = ? AND map_version = ?`, [userId, mapVersion]);
  return yard;
};

export const mapAvailabilitySummary = async () => {
  const [data] = await postgres.em.getConnection().execute<{ map2Players: number; map3Players: number; parkedMap2: number; parkedMap3: number }[]>(`
    SELECT (SELECT count(*)::int FROM bym.save WHERE type = 'main' AND mapversion = 2) AS "map2Players",
      (SELECT count(*)::int FROM bym.save WHERE type = 'main' AND mapversion = 3) AS "map3Players",
      (SELECT count(*)::int FROM bym.map_parked_yard WHERE map_version = 2) AS "parkedMap2",
      (SELECT count(*)::int FROM bym.map_parked_yard WHERE map_version = 3) AS "parkedMap3"`);
  return data;
};

/** Keeps pre-pause production, while shifting the parked clock by the dormant interval. */
export function resumeTerritoryClock(data: Save["buildingresources"], elapsed: number) {
  if (!data) return {};
  const result = structuredClone(data);
  if (typeof result.t === "number") result.t += elapsed;
  for (const [key, value] of Object.entries(result)) {
    if (key.startsWith("b") && value && typeof value === "object" && typeof value.t === "number") value.t += elapsed;
  }
  return result;
}

function resourceIncome(save: Save, outposts: Pick<Save, "level">[], now: number) {
  const rate = outposts.reduce((total, outpost) => total + (RESOURCE_PRODUCTION_RATES[outpost.level] ?? 0), 0);
  const last = Number(save.buildingresources?.t || now);
  const accumulated = Math.max(0, Math.floor(rate * (now - last)));
  if (save.resources && accumulated > 0) {
    for (const key of RESOURCE_KEYS) save.resources[key] = Number(save.resources[key] ?? 0) + accumulated;
  }
  save.buildingresources = { ...save.buildingresources, t: now };
}

const resourceOutposts = (em: PostgresEM, save: Save) => em.find(Save, {
  saveuserid: save.userid, type: BaseType.OUTPOST, mapversion: MapRoomVersion.V3,
  worldid: save.worldid, wmid: EnumYardType.RESOURCE, suspended: false,
}, { fields: ["level"] });

/** Detaches the main save with SQL because Save.cell has orphanRemoval enabled. */
async function parkYard(em: PostgresEM, user: User, save: Save, now: number) {
  if (!save.worldid || !save.cell || ![MapRoomVersion.V2, MapRoomVersion.V3].includes(save.mapversion))
    conflict("Um quintal está sem uma posição válida. Nenhuma transferência foi aplicada.");
  const cell = await em.findOne(WorldMapCell, { cellid: save.cell!.cellid, uid: user.userid, world: save.worldid!,
    map_version: save.mapversion, baseid: save.baseid, suspended: false }, { lockMode: LockMode.PESSIMISTIC_WRITE });
  if (!cell || cell.destroyed_at) conflict("Um quintal está sem uma posição válida. Nenhuma transferência foi aplicada.");
  if (await parkedMapYard(em, user.userid, save.mapversion)) conflict("Um território já está reservado para esta conta.");
  if (save.mapversion === MapRoomVersion.V3) resourceIncome(save, await resourceOutposts(em, save), now);
  await em.flush();

  const state = { homebase: [String(cell!.x), String(cell!.y)], outposts: save.outposts, buildingresources: save.buildingresources,
    bookmarks: user.bookmarks, cantmovetill: save.cantmovetill ?? null, empiredestroyed: save.empiredestroyed };
  await em.execute(`INSERT INTO bym.map_parked_yard (user_id, map_version, world_id, home_cell_id, alliance_id, alliance_role, state)
    VALUES (?, ?, ?, ?, ?, ?, ?::jsonb)`, [user.userid, save.mapversion, save.worldid, cell!.cellid,
      user.alliance_id ?? null, user.alliance_role ?? null, JSON.stringify(state)]);
  await em.nativeUpdate(WorldMapCell, { uid: user.userid, world: save.worldid!, map_version: save.mapversion }, { suspended: true });
  await em.nativeUpdate(Save, { saveuserid: user.userid, worldid: save.worldid, type: BaseType.OUTPOST }, { suspended: true });
  await em.execute(`UPDATE bym.save SET cell_cellid = NULL, worldid = NULL, homebase = NULL, outposts = '[]'::jsonb,
    buildingresources = '{}'::jsonb, cantmovetill = NULL, empiredestroyed = 0, usemap = 0 WHERE basesaveid = ?`, [save.basesaveid]);
  await em.execute(`UPDATE bym."user" SET alliance_id = NULL, alliance_role = NULL, bookmarks = '{}'::jsonb WHERE userid = ?`, [user.userid]);
  // Discard the loaded owning relation before attaching the new cell. Refreshing
  // an already managed Save would schedule its old cell for orphan removal.
  em.clear();
}

async function restoreYard(em: PostgresEM, user: User, save: Save, parked: ParkedYard, now: number) {
  const cell = await em.findOne(WorldMapCell, { cellid: parked.homeCellId, uid: user.userid, world: parked.worldId,
    map_version: parked.mapVersion, baseid: save.baseid, suspended: true }, { lockMode: LockMode.PESSIMISTIC_WRITE });
  if (!cell) conflict("A posição reservada de um quintal está indisponível. Nenhuma transferência foi aplicada.");
  const state = parked.state;
  const elapsed = Math.max(0, Math.floor(now - parked.parkedAt));
  await em.execute(`UPDATE bym.save SET cell_cellid = ?, worldid = ?, homebase = ?::jsonb, outposts = ?::jsonb,
    buildingresources = ?::jsonb, cantmovetill = ?, empiredestroyed = ?, mapversion = ?, usemap = 1, mr2upgraded = true WHERE basesaveid = ?`,
  [parked.homeCellId, parked.worldId, JSON.stringify([String(cell!.x), String(cell!.y)]), JSON.stringify(state.outposts ?? []),
    JSON.stringify(resumeTerritoryClock(state.buildingresources, elapsed)), state.cantmovetill, state.empiredestroyed ?? 0, parked.mapVersion, save.basesaveid]);
  await em.execute(`UPDATE bym."user" SET alliance_id = ?, alliance_role = ?, bookmarks = ?::jsonb WHERE userid = ?`,
    [parked.allianceId, parked.allianceRole, JSON.stringify(state.bookmarks ?? {}), user.userid]);
  await em.nativeUpdate(WorldMapCell, { uid: user.userid, world: parked.worldId, map_version: parked.mapVersion }, { suspended: false });
  await em.nativeUpdate(Save, { saveuserid: user.userid, worldid: parked.worldId, type: BaseType.OUTPOST }, { suspended: false });
  await em.execute("DELETE FROM bym.map_parked_yard WHERE user_id = ? AND map_version = ?", [user.userid, parked.mapVersion]);
  em.clear();
}

async function moveYard(em: PostgresEM, userId: number, target: MapRoomVersion, now: number) {
  let user = await em.findOneOrFail(User, userId, { populate: ["save.cell"] });
  let save = user.save!;
  if (save.mapversion === target) return;
  if (save.mapversion >= MapRoomVersion.V2 && (!save.worldid || !save.cell))
    conflict(`A conta #${userId} está sem uma posição válida. Nenhuma transferência foi aplicada.`);
  if (save.worldid) {
    await parkYard(em, user, save, now);
    user = await em.findOneOrFail(User, userId, { populate: ["save.cell"] });
    save = user.save!;
  }
  const parked = await parkedMapYard(em, user.userid, target);
  if (parked) {
    await restoreYard(em, user, save, parked, now);
    user = await em.findOneOrFail(User, userId, { populate: ["save.cell"] });
    save = user.save!;
  }
  else if (target === MapRoomVersion.V2) await joinOrCreateWorld(user, save, em);
  else conflict("O território do Mapa 3 não foi encontrado na reserva.");
  await em.refresh(save);
  if (!save.worldid || save.mapversion !== target || !save.cell) conflict("A transferência de um quintal não foi concluída.");
  save.stats = { ...save.stats, other: { ...save.stats?.other, mrl: target } };
  if (target === MapRoomVersion.V3) {
    const capacity = (await resourceOutposts(em, save)).reduce((sum, outpost) => sum + (RESOURCE_CAPACITIES[outpost.level] ?? 0), 0);
    save.resources = overworldResourcesWithCapacity(save, capacity);
  } else save.resources = overworldResourcesWithCapacity(save);
  await em.populate(user, ["infernosave"]);
  if (user.infernosave) user.infernosave.worldid = save.worldid;
  await em.flush();
}

/** A single atomic switch, applied only while the affected accounts have no active game activity. */
export async function setMap3Availability(actor: number, revision: number, enabled: boolean) {
  await postgres.em.transactional(async (em) => {
    await em.execute(`SELECT pg_advisory_xact_lock(${MAP_POLICY_LOCK})`);
    const [moderator] = await em.execute<{ userid: number }[]>(`SELECT userid FROM bym."user"
      WHERE userid = ? AND server_role = 'moderator' AND NOT banned AND archived_at IS NULL FOR SHARE`, [actor]);
    if (!moderator) throw new ClientSafeError({ status: Status.FORBIDDEN, message: "Acesso restrito à moderação.", data: {} });
    const [settings] = await em.execute<{ revision: number; enabled: boolean }[]>(
      'SELECT revision, map3_enabled AS enabled FROM bym.launcher_event_settings WHERE singleton FOR UPDATE');
    if (!settings || settings.revision !== revision) conflict("Os dados mudaram. Atualize o painel e tente novamente.");
    if (settings.enabled === enabled) return;
    const ids = enabled
      ? await em.execute<{ id: number }[]>("SELECT user_id AS id FROM bym.map_parked_yard WHERE map_version = 3 ORDER BY user_id")
      : await em.execute<{ id: number }[]>(`SELECT u.userid AS id FROM bym."user" u JOIN bym.save s ON u.save_basesaveid = s.basesaveid
          WHERE s.type = 'main' AND s.mapversion = 3 ORDER BY u.userid`);
    if (!enabled) {
      const [unlinked] = await em.execute<{ count: number }[]>(`SELECT count(*)::int AS count FROM bym.save s
        WHERE s.type = 'main' AND s.mapversion = 3 AND NOT EXISTS (
          SELECT 1 FROM bym."user" u WHERE u.save_basesaveid = s.basesaveid AND u.userid = s.userid)`);
      if (unlinked.count) conflict("Há quintais do Mapa 3 sem vínculo válido com a conta. Nenhuma transferência foi aplicada.");
    }
    const userIds = ids.map(({ id }) => id);
    const users = await em.find(User, { userid: { $in: userIds } }, { populate: ["save", "save.cell"], refresh: true, orderBy: { userid: "ASC" } });
    if (users.length !== userIds.length) conflict("Uma conta vinculada ao território está indisponível.");
    const active = await Promise.all(users.map(async ({ userid }) => (await redis.get(mapActivityKey(userid))) ||
      (await redis.get(`last-seen:main:${userid}`)) ||
      (await redis.get(`last-seen:inferno:${userid}`))));
    if (active.some(Boolean)) conflict("Há jogadores afetados online. Peça que salvem e fechem o jogo, aguarde cerca de dois minutos e tente novamente.");
    if (users.length) {
      const attacked = await em.find(Save, { $or: [{ saveuserid: { $in: userIds } },
        { active_attack_log: { attacker_userid: { $in: userIds } } }], suspended: false, attackid: { $ne: 0 } },
        { fields: ["attackid", "attacks"] });
      if (attacked.some(isAttackActive)) conflict("Há ataques em andamento nos quintais afetados. Aguarde seu término.");
    }
    for (const user of users) {
      if (!user.save) conflict("Uma conta vinculada ao território está sem o quintal principal.");
      await moveYard(em, user.userid, enabled ? MapRoomVersion.V3 : MapRoomVersion.V2, getCurrentDateTime());
    }
    for (const user of users) await redis.del(sessionTokenKey(SessionType.GAME, user.email, ""));
    await em.execute(`UPDATE bym.launcher_event_settings SET map3_enabled = ?, revision = revision + 1,
      updated_by = ?, updated_at = now() WHERE singleton`, [enabled, actor]);
  }, { clear: true });
  await invalidateWorldsCache();
  invalidateWorldSnapshots();
  invalidateAllianceSnapshot();
}
