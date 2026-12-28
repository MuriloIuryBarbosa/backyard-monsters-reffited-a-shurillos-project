import { expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";
import config from "../src/mikro-orm.config.js";
import { AddReferralManagement } from "../src/database/migrations/20261223_AddReferralManagement.js";
import { GameEvent } from "../src/enums/GameEvent.js";
import type { CalendarControls } from "../src/config/EventCalendarConfig.js";
import { getCurrentDateTime } from "../src/utils/getCurrentDateTime.js";

test("referrals, public status and rankings use PostgreSQL correctly", async () => {
  const name = "bymr_referral_check_" + Date.now();
  const admin = await MikroORM.init({ ...config, debug: false });
  let db: typeof admin | undefined;
  let created = false;
  try {
    await admin.em.getConnection().execute(`CREATE DATABASE "${name}"`);
    created = true;
    db = await MikroORM.init({ ...config, dbName: name, debug: false });
    const conn = db.em.getConnection();
    await conn.execute(`
      CREATE SCHEMA bym;
      CREATE TABLE bym."user" (userid integer PRIMARY KEY, username text, save_basesaveid integer,
        banned boolean DEFAULT false, archived_at timestamptz, sendinvite integer DEFAULT 0);
      CREATE TABLE bym.save (basesaveid integer PRIMARY KEY, userid integer, type text, credits integer);
      CREATE TABLE bym.shiny_signup_award (player_id integer, starting_balance integer, claimed_at timestamptz);
      CREATE TABLE bym.launcher_referral_code (user_id integer PRIMARY KEY, code varchar(8) NOT NULL UNIQUE);
      CREATE TABLE bym.launcher_referral_reward (invitee_user_id integer PRIMARY KEY, inviter_user_id integer NOT NULL,
        referral_code varchar(8) NOT NULL, rewarded_shiny integer NOT NULL CHECK (rewarded_shiny > 0),
        rewarded_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE bym.alliance (id integer PRIMARY KEY, name text, map_version integer);
      CREATE TABLE bym.alliance_stats (alliance_id integer PRIMARY KEY, member_count integer, empire_points bigint, server_rank integer);
      INSERT INTO bym."user" (userid, username, save_basesaveid) VALUES (7,'Ana',42),(8,'Bia',NULL),(9,'Caio',NULL);
      INSERT INTO bym.save VALUES (42,7,'main',100);
      INSERT INTO bym.launcher_referral_code VALUES (7,'ABCDEFGH'), (9,'HGFEDCBA');
      INSERT INTO bym.alliance VALUES (1,'Primeira',3),(2,'Segunda',2),(3,'Empatada',3);
      INSERT INTO bym.alliance_stats VALUES (1,4,5000,1),(2,2,1000,3),(3,3,5000,1);
    `);
    const migration = new AddReferralManagement(db.driver, db.config);
    await migration.up();
    for (const sql of migration.getQueries()) await conn.execute(sql);
    const em = db.em.fork();
    mock.module("../src/server.js", () => ({ postgres: { em }, redis: {} }));
    const { applyReferralReward, getReferralInvite, getReferralManagement, updateReferralSettings } = await import("../src/services/launcher/referrals.js");
    const { launcherAllianceRanking, launcherOutpostRanking, launcherServerStatus } = await import("../src/services/launcher/community.js");
    const invite = await getReferralInvite(8);
    expect(invite.code).toMatch(/^[A-Z0-9]{8}$/);
    expect(new URL(invite.inviteLink).searchParams.get("convite")).toBe(invite.code);
    expect((await getReferralInvite(8)).code).toBe(invite.code);
    expect((await launcherAllianceRanking(1)).alliances).toEqual([
      { id: 1, name: "Primeira", mapVersion: 3, members: 4, points: "5000", position: 1 },
      { id: 3, name: "Empatada", mapVersion: 3, members: 3, points: "5000", position: 1 },
      { id: 2, name: "Segunda", mapVersion: 2, members: 2, points: "1000", position: 3 },
    ]);
    await conn.execute(`
      ALTER TABLE bym.save ADD COLUMN cell_cellid integer, ADD COLUMN mapversion integer,
        ADD COLUMN worldid text, ADD COLUMN suspended boolean DEFAULT false;
      CREATE TABLE bym.world_map_cell (cellid integer PRIMARY KEY, uid integer, world_id text,
        map_version integer, base_type integer, suspended boolean DEFAULT false);
      INSERT INTO bym."user" (userid, username)
        SELECT id, 'Player ' || id FROM generate_series(100, 129) id;
      INSERT INTO bym.world_map_cell
        SELECT id, id, 'world', 2, 3, false FROM generate_series(100, 129) id;
      INSERT INTO bym.save (basesaveid, userid, type, cell_cellid, mapversion, worldid)
        SELECT id, id, 'outpost', id, 2, 'world' FROM generate_series(100, 129) id;
      INSERT INTO bym.world_map_cell VALUES
        (201,100,'world',2,3,false), (202,101,'world',2,3,false),
        (203,100,'world',2,3,true), (204,100,'world',3,3,false),
        (205,100,'world',2,3,false), (206,102,'world',2,3,false);
      INSERT INTO bym.save (basesaveid, userid, type, cell_cellid, mapversion, worldid, suspended) VALUES
        (201,100,'outpost',201,2,'world',false), (202,101,'outpost',202,2,'world',false),
        (203,100,'outpost',203,2,'world',false), (204,100,'outpost',204,3,'world',false),
        (205,100,'outpost',205,2,'world',true), (206,999,'outpost',206,2,'world',false);
      UPDATE bym."user" SET banned = true WHERE userid = 128;
      UPDATE bym."user" SET archived_at = now() WHERE userid = 129;
    `);
    const first = await launcherOutpostRanking(1);
    expect(first.hasMore).toBe(true);
    expect(first.players.slice(0, 3)).toEqual([
      { id: 100, username: "Player 100", outposts: 2, position: 1, mapVersion: 2 },
      { id: 101, username: "Player 101", outposts: 2, position: 1, mapVersion: 2 },
      { id: 102, username: "Player 102", outposts: 1, position: 3, mapVersion: 2 },
    ]);
    const second = await launcherOutpostRanking(2);
    expect(second.hasMore).toBe(false);
    expect(second.players.map(player => player.id)).toEqual([125, 126, 127]);
    await conn.execute(`CREATE TABLE bym.launcher_event_settings (
      singleton boolean PRIMARY KEY, revision integer, krallen_enabled boolean, krallen_start_at integer,
      krallen_schedule jsonb, event_calendar jsonb, dave_club_enabled boolean, map3_enabled boolean)`);
    const calendar: CalendarControls = Object.fromEntries(Object.values(GameEvent).map(event => [event, { enabled: false, startAt: null }]));
    await conn.execute(`INSERT INTO bym.launcher_event_settings VALUES
      (true, 1, false, 0, '[]'::jsonb, ?::jsonb, false, false)`, [JSON.stringify(calendar)]);
    expect(await launcherServerStatus()).toEqual({ map3Enabled: false, events: [] });
    calendar[GameEvent.WMI1] = { enabled: true, startAt: getCurrentDateTime() - 60 };
    await conn.execute(`UPDATE bym.launcher_event_settings SET map3_enabled = true, krallen_enabled = true,
      event_calendar = ?::jsonb`, [JSON.stringify(calendar)]);
    expect(await launcherServerStatus()).toEqual({
      map3Enabled: true, events: ["Invasão de Monstros Selvagens I", "Caçada ao Krallen"],
    });
    await em.transactional(tx => applyReferralReward(tx, 8, "abcdefgh"));
    expect((await conn.execute(`SELECT credits FROM bym.save WHERE basesaveid = 42`))[0].credits).toBe(5100);
    await em.transactional(tx => applyReferralReward(tx, 8, "ABCDEFGH"));
    expect((await conn.execute(`SELECT credits FROM bym.save WHERE basesaveid = 42`))[0].credits).toBe(5100);
    await em.transactional(tx => applyReferralReward(tx, 10, "HGFEDCBA"));
    expect((await conn.execute(`SELECT rewarded_shiny, credited_at FROM bym.launcher_referral_reward WHERE invitee_user_id = 10`))[0])
      .toEqual({ rewarded_shiny: 5000, credited_at: null });
    await updateReferralSettings(7, { revision: 1, enabled: false, amount: 7000 });
    await em.transactional(tx => applyReferralReward(tx, 11, "ABCDEFGH"));
    const listing = await getReferralManagement(1);
    expect(listing.rows[0]).toMatchObject({ code: "ABCDEFGH", conversions: 2, shiny: "5000" });
    expect((await conn.execute(`SELECT credits FROM bym.save WHERE basesaveid = 42`))[0].credits).toBe(5100);
  } finally {
    if (db) await db.close(true);
    if (created) await admin.em.getConnection().execute(`DROP DATABASE "${name}"`);
    await admin.close(true);
  }
}, 30000);
