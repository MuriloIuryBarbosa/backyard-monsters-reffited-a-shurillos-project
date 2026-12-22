import { expect, mock, test } from "bun:test";
import { MikroORM, RequestContext } from "@mikro-orm/core";
import { PostgreSqlDriver } from "@mikro-orm/postgresql";
import { BaseType } from "../src/enums/Base.js";
import { MapRoomVersion, MapRoomCell } from "../src/enums/MapRoom.js";
import { EnumYardType } from "../src/enums/EnumYardType.js";
import { AllianceRole } from "../src/enums/Alliance.js";
import { getCurrentDateTime } from "../src/utils/getCurrentDateTime.js";

// Run on a newly initialized, disposable PostgreSQL instance with MAP_QA_DB=1.
// The test creates the schema and applies the actual migration.
if (process.env.MAP_QA_DB !== "1" || process.env.DB_HOST !== "127.0.0.1" || process.env.DB_NAME !== "mapqa")
  throw new Error("A disposable local mapqa database is required.");

const presence = new Set<string>();
const postgres = {} as { em: import("../src/types/PostgresEM.js").PostgresEM };
mock.module("../src/server.js", () => ({
  postgres,
  redis: { get: async (key: string) => presence.has(key) ? "1" : null, del: async () => 1 },
}));

const { default: config } = await import("../src/mikro-orm.config.js");
const { Save } = await import("../src/database/models/save.model.js");
const { User, ServerRole } = await import("../src/database/models/user.model.js");
const { World } = await import("../src/database/models/world.model.js");
const { WorldMapCell } = await import("../src/database/models/worldmapcell.model.js");
const { Alliance } = await import("../src/database/models/alliance.model.js");
const { getDefaultBaseData } = await import("../src/game-data/getDefaultBaseData.js");
const { AddMapRoomSuspension } = await import("../src/database/migrations/20261222_AddMapRoomSuspension.js");
const { setMap3Availability, parkedMapYard, guardReservedTerritory } = await import("../src/services/maproom/mapAvailability.js");
const { generateBaseId } = await import("../src/utils/generateBaseId.js");
const { getEventSettings } = await import("../src/services/events/eventSettings.js");

test("reserves both territories, preserves progress and rejects a switch with an active account", async () => {
  const orm = await MikroORM.init<PostgreSqlDriver>({ ...config, debug: false });
  postgres.em = orm.em;
  try {
    await orm.schema.create();
    await RequestContext.create(orm.em, async () => {
      const em = orm.em;
      await em.execute(`CREATE TABLE bym.launcher_event_settings (
        singleton boolean PRIMARY KEY, revision int NOT NULL DEFAULT 0, krallen_enabled bool DEFAULT true,
        krallen_start_at bigint DEFAULT 1792774800, krallen_schedule jsonb DEFAULT '[]',
        event_calendar jsonb DEFAULT '{}', dave_club_enabled bool DEFAULT true, updated_by int, updated_at timestamptz
      ); INSERT INTO bym.launcher_event_settings(singleton) VALUES (true);
      ALTER TABLE bym.save DROP COLUMN suspended;
      ALTER TABLE bym.world_map_cell DROP COLUMN suspended;`);
      const migration = new AddMapRoomSuspension(orm.driver, orm.config);
      await migration.up();
      for (const query of migration.getQueries()) await em.execute(String(query));

      const player = em.create(User, { username: "Map QA", email: "mapqa@example.invalid", password: "fixture" });
      const moderator = em.create(User, { username: "QA moderator", email: "modqa@example.invalid", password: "fixture", server_role: ServerRole.MODERATOR });
      await em.flush();
      const world = em.create(World, { name: "Original", map_version: 3, playerCount: 1 });
      const map2 = em.create(World, { name: "Temporary", map_version: 2, playerCount: 0 });
      const home = new WorldMapCell(world, 200, 200, 140);
      Object.assign(home, { uid: player.userid, baseid: "100000000", base_type: EnumYardType.PLAYER, map_version: 3 });
      const resource = new WorldMapCell(world, 201, 200, 140);
      const resourceId = generateBaseId(world.uuid, 201, 200, 3);
      Object.assign(resource, { uid: player.userid, baseid: resourceId, base_type: EnumYardType.RESOURCE, map_version: 3 });
      const yard = em.create(Save, { ...getDefaultBaseData(player, BaseType.MAIN), baseid: home.baseid, cell: home,
        worldid: world.uuid, mapversion: 3, homebase: ["200", "200"], outposts: [[201, 200, resourceId]],
        buildingresources: { t: getCurrentDateTime() }, credits: 12345, points: "98765",
        resources: { r1: 12000000, r2: 10, r3: 20, r4: 30 } });
      const outpost = em.create(Save, { ...getDefaultBaseData(player, BaseType.OUTPOST),
        type: BaseType.OUTPOST, baseid: resourceId, cell: resource, worldid: world.uuid, mapversion: 3,
        wmid: EnumYardType.RESOURCE, level: 2 });
      const alliance = em.create(Alliance, { name: "Original alliance", leader_userid: player.userid, world_id: world.uuid, map_version: 3 });
      const inferno = em.create(Save, { ...getDefaultBaseData(player, BaseType.INFERNO),
        baseid: "100000001", type: BaseType.INFERNO, worldid: world.uuid });
      em.persist([home, resource, world, map2, yard, outpost, alliance, inferno]);
      await em.flush();
      player.save = yard;
      player.infernosave = inferno;
      player.alliance_id = alliance.id;
      player.alliance_role = AllianceRole.LEADER;
      player.bookmarks = { original: "bookmark" };
      await em.flush();
      const playerId = player.userid, moderatorId = moderator.userid, homeId = home.cellid, resourceSaveId = outpost.basesaveid;
      em.clear();

      presence.add(`last-seen:main:${playerId}`);
      await expect(setMap3Availability(moderatorId, 0, false)).rejects.toThrow("online");
      presence.clear();
      await expect(setMap3Availability(playerId, 0, false)).rejects.toThrow();
      expect((await getEventSettings()).map3Enabled).toBe(true);
      const invalid = em.create(User, { username: "Unplaced", email: "unplaced@example.invalid", password: "fixture" });
      await em.flush();
      invalid.save = em.create(Save, { ...getDefaultBaseData(invalid, BaseType.MAIN), baseid: "100000002", mapversion: 3 });
      await em.flush();
      await expect(setMap3Availability(moderatorId, 0, false)).rejects.toThrow("posição");
      em.clear();
      expect((await em.findOneOrFail(WorldMapCell, homeId)).suspended).toBe(false);
      expect((await getEventSettings()).map3Enabled).toBe(true);
      const invalidYard = await em.findOneOrFail(Save, { baseid: "100000002" });
      invalidYard.mapversion = 1;
      await em.flush();
      em.clear();
      await setMap3Availability(moderatorId, 0, false);
      em.clear();
      let active = await em.findOneOrFail(User, playerId, { populate: ["save.cell"] });
      expect(active.save!.mapversion).toBe(MapRoomVersion.V2);
      expect(active.save!.credits).toBe(12345);
      expect(active.save!.points).toBe("98765");
      expect(active.save!.resources!.r1).toBeGreaterThanOrEqual(12000000);
      expect((await em.findOneOrFail(Save, inferno.basesaveid)).worldid).toBe(active.save!.worldid);
      expect(active.alliance_id).toBeNull();
      expect((await em.findOneOrFail(WorldMapCell, homeId)).suspended).toBe(true);
      expect((await em.findOneOrFail(Save, resourceSaveId)).suspended).toBe(true);
      expect((await parkedMapYard(em, playerId, 3)).homeCellId).toBe(homeId);
      expect((await getEventSettings()).map3Enabled).toBe(false);
      await expect(guardReservedTerritory(resourceId, world.uuid, MapRoomVersion.V3)).rejects.toThrow();

      const temporaryCell = active.save!.cell!.cellid;
      const temporaryWorld = active.save!.worldid!;
      const tempCell = new WorldMapCell(await em.findOneOrFail(World, temporaryWorld), 10, 10, 140);
      const tempId = generateBaseId(temporaryWorld, 10, 10);
      Object.assign(tempCell, { uid: playerId, baseid: tempId, base_type: MapRoomCell.OUTPOST, map_version: 2 });
      const tempOutpost = em.create(Save, { ...getDefaultBaseData(active, BaseType.OUTPOST), type: BaseType.OUTPOST,
        baseid: tempId, cell: tempCell, worldid: temporaryWorld, mapversion: 2, level: 3 });
      active.save!.outposts = [[10, 10, tempId]];
      active.save!.credits += 33;
      active.save!.points = "98865";
      em.persist(tempCell);
      await em.flush();
      const tempSaveId = tempOutpost.basesaveid;
      em.clear();

      await setMap3Availability(moderatorId, 1, true);
      em.clear();
      active = await em.findOneOrFail(User, playerId, { populate: ["save.cell"] });
      expect(active.save!.cell!.cellid).toBe(homeId);
      expect(active.save!.outposts).toEqual([[201, 200, resourceId]]);
      expect(active.save!.credits).toBe(12378);
      expect(active.save!.points).toBe("98865");
      expect((await em.findOneOrFail(Save, inferno.basesaveid)).worldid).toBe(world.uuid);
      expect(active.alliance_id).toBe(alliance.id);
      expect(active.bookmarks).toEqual({ original: "bookmark" });
      expect((await em.findOneOrFail(Save, resourceSaveId)).suspended).toBe(false);
      expect((await em.findOneOrFail(Save, tempSaveId)).suspended).toBe(true);
      await expect(guardReservedTerritory(tempId, temporaryWorld, MapRoomVersion.V2)).rejects.toThrow();
      await setMap3Availability(moderatorId, 2, false);
      em.clear();
      active = await em.findOneOrFail(User, playerId, { populate: ["save.cell"] });
      expect(active.save!.cell!.cellid).toBe(temporaryCell);
      expect(active.save!.outposts).toEqual([[10, 10, tempId]]);
      expect((await em.findOneOrFail(Save, tempSaveId)).suspended).toBe(false);
      expect(active.save!.credits).toBe(12378);
    });
  } finally {
    await orm.close(true);
  }
}, 30000);
