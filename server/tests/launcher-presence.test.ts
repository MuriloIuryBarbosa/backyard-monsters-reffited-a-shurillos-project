import { expect, mock, test } from "bun:test";

const players = [
  { userid: 1, username: "Zeca", archived_at: null, banned: false },
  { userid: 2, username: "Ana", archived_at: null, banned: false },
  { userid: 3, username: "Banido", archived_at: null, banned: true },
  { userid: 4, username: "Arquivado", archived_at: new Date(), banned: false },
];

let presenceKeys: string[] = [];
let redisSnapshot: string | null = null;
const find = mock((_entity, where: { userid: { $in: number[] }; archived_at: null; banned: boolean }) =>
  players.filter((player) => where.userid.$in.includes(player.userid) &&
    player.archived_at === where.archived_at && player.banned === where.banned));

mock.module("../src/server.js", () => ({
  postgres: { em: { count: async () => 3, find } },
  redis: {
    get: async () => redisSnapshot,
    setex: async (_key: string, _seconds: number, value: string) => { redisSnapshot = value; },
    send: async () => ["0", presenceKeys],
  },
}));

const { launcherOverview, launcherPresence } = await import("../src/services/launcher/community.js");

test("the online list and counter share a snapshot of distinct eligible players", async () => {
  presenceKeys = ["last-seen:main:1", "last-seen:inferno:1", "last-seen:inferno:2",
    "last-seen:main:3", "last-seen:main:4", "last-seen:other:5"];
  redisSnapshot = null;

  expect(await launcherOverview()).toEqual({ registered: 3, online: 2 });
  expect(find).toHaveBeenCalledTimes(1);
  expect(find.mock.calls[0][1].userid.$in).toEqual([1, 2, 3, 4]);

  presenceKeys = [];
  expect(await launcherPresence()).toEqual({ registered: 3, players: ["Ana", "Zeca"] });
  expect(find).toHaveBeenCalledTimes(1);

  redisSnapshot = null;
  expect(await launcherPresence()).toEqual({ registered: 3, players: [] });
  expect(await launcherOverview()).toEqual({ registered: 3, online: 0 });
  expect(find).toHaveBeenCalledTimes(1);
});
