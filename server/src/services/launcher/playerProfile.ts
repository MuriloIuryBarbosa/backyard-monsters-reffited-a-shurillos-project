import { ServerRole, User } from "../../database/models/user.model.js";
import { World } from "../../database/models/world.model.js";
import { WorldMapCell } from "../../database/models/worldmapcell.model.js";
import { MapRoom2, MapRoom3, MapRoomCell, MapRoomVersion, Terrain } from "../../enums/MapRoom.js";
import { EnumYardType } from "../../enums/EnumYardType.js";
import { FriendRelation } from "../../enums/Friend.js";
import { postgres } from "../../server.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { calculateBaseLevel } from "../base/calculateBaseLevel.js";
import { hasCompletedFanQuest, mergeFanQuest } from "../base/fanQuest.js";
import { getFriendRelation } from "../friends/friendList.js";

const questProgress = (value: unknown): JsonObject => {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
};

const completedMissions = (surface: unknown, inferno: unknown) => {
  const missions: { id: string; region: string; claimed: boolean }[] = [];
  for (const [region, quests] of [["surface", surface], ["inferno", inferno]] as const) {
    const completed = new Map<string, boolean>();
    for (const [code, value] of Object.entries(questProgress(quests))) {
      if ((value !== 1 && value !== 2 && value !== "1" && value !== "2") || !/^[A-Z][A-Z0-9_]{0,31}$/i.test(code)) continue;
      const canonical = code.toUpperCase();
      const id = canonical === "UC100" ? "UC12" : canonical;
      if (!completed.has(id) || Number(value) === 2) completed.set(id, Number(value) === 2);
    }
    for (const [id, claimed] of completed) missions.push({ id, region, claimed });
  }
  return missions;
};

export const launcherPlayerProfile = async (viewer: User, id: number) => {
  const player = await postgres.em.findOne(User, { userid: id, archived_at: null, banned: false }, {
    fields: ["userid", "username", "server_role", "blockedUsers", "save.basesaveid", "save.baseid", "save.points", "save.basevalue",
      "save.quests", "save.fan", "save.storedata", "save.mapversion", "save.worldid", "infernosave.quests"],
    populate: ["save", "infernosave"],
  });
  if (!player) return null;

  const yard = player.save;
  const ownProfile = viewer.userid === id;
  const relation = ownProfile ? null : await getFriendRelation(viewer.userid, id);
  const blocked = viewer.blockedUsers.includes(id) || player.blockedUsers.includes(viewer.userid);
  const maySeeLocation = ownProfile || viewer.server_role === ServerRole.MODERATOR ||
    Boolean(yard && relation === FriendRelation.FRIENDS);
  const profile = {
    id: player.userid,
    username: player.username,
    moderator: player.server_role === ServerRole.MODERATOR,
    level: yard ? calculateBaseLevel(yard.points, yard.basevalue) : null,
    relation: blocked ? null : relation,
    missions: completedMissions(mergeFanQuest(yard?.quests, hasCompletedFanQuest(yard)), mergeFanQuest(player.infernosave?.quests, false)),
    locationShared: maySeeLocation,
  };
  if (!maySeeLocation || !yard?.worldid ||
      (yard.mapversion !== MapRoomVersion.V2 && yard.mapversion !== MapRoomVersion.V3))
    return { ...profile, location: null };

  const mapVersion = yard.mapversion;
  const [cell, world] = await Promise.all([
    postgres.em.findOne(WorldMapCell, {
      world: yard.worldid,
      map_version: mapVersion,
      baseid: yard.baseid,
      uid: id,
      base_type: mapVersion === MapRoomVersion.V2 ? MapRoomCell.HOMECELL : EnumYardType.PLAYER,
      destroyed_at: null,
      save: { basesaveid: yard.basesaveid },
      ...(mapVersion === MapRoomVersion.V2 ? { terrainHeight: { $gt: Terrain.WATER3 } } : {}),
    }, { fields: ["x", "y"] }),
    postgres.em.findOne(World, { uuid: yard.worldid, map_version: mapVersion }, { fields: ["name"] }),
  ]);
  const bounds = mapVersion === MapRoomVersion.V2 ? MapRoom2 : MapRoom3;
  if (!world || !cell || cell.x < 0 || cell.x >= bounds.WIDTH || cell.y < 0 || cell.y >= bounds.HEIGHT)
    return { ...profile, location: null };

  if (!ownProfile) await postgres.em.populate(viewer, ["save"], { fields: ["save.worldid", "save.mapversion"] });
  const location = {
    mapVersion,
    world: world.name,
    x: cell.x,
    y: cell.y,
    sameWorld: ownProfile || (viewer.save?.worldid === yard.worldid && viewer.save.mapversion === mapVersion),
  };
  return { ...profile, location };
};
