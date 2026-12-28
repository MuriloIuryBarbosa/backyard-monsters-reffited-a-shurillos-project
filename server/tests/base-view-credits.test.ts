import { expect, mock, test } from "bun:test";

mock.module("../src/server.js", () => ({ postgres: {}, redis: {} }));

const { Save } = await import("../src/database/models/save.model.js");
const { User } = await import("../src/database/models/user.model.js");
const { BaseType } = await import("../src/enums/Base.js");
const { buildSaveData } = await import("../src/services/base/mapSaveData.js");

test("viewing an enemy yard keeps the player's shiny balance and the owner's resources", () => {
  const player = new User();
  player.userid = 1;
  player.shiny_locked = false;
  const main = new Save();
  main.userid = player.userid;
  main.credits = 5000;
  player.save = main;

  const enemy = new Save();
  enemy.userid = 2;
  enemy.type = BaseType.OUTPOST;
  enemy.credits = 0;
  const resources = { r1: 10, r2: 20, r3: 30, r4: 40 };

  expect(buildSaveData(enemy, player, { resources }).credits).toBe(5000);
  expect(buildSaveData(enemy, player, { resources }).resources).toEqual(resources);
  expect(enemy.credits).toBe(0);
  enemy.credits = 9000;
  expect(buildSaveData(enemy, player, null).credits).toBe(5000);
  player.shiny_locked = true;
  expect(buildSaveData(enemy, player, null).credits).toBe(0);
});

test("owned outposts and Inferno yards use the main yard balance", () => {
  const player = new User();
  player.userid = 1;
  player.shiny_locked = false;
  const main = new Save();
  main.userid = player.userid;
  main.credits = 5000;
  main.resources = { r1: 1, r2: 2, r3: 3, r4: 4 };
  player.save = main;

  const yard = new Save();
  yard.userid = player.userid;
  yard.credits = 10;
  yard.type = BaseType.OUTPOST;
  expect(buildSaveData(yard, player, null).credits).toBe(5000);
  expect(buildSaveData(yard, player, null).resources).toEqual(main.resources);
  yard.type = BaseType.INFERNO;
  expect(buildSaveData(yard, player, null).credits).toBe(5000);
  player.shiny_locked = true;
  expect(buildSaveData(yard, player, null).credits).toBe(0);
});

test("a missing main save cannot expose another player's shiny balance", () => {
  const player = new User();
  const enemy = new Save();
  enemy.credits = 9000;
  expect(() => buildSaveData(enemy, player, null)).toThrow("main save");
});
