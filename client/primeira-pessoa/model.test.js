import { describe, expect, test } from "bun:test";
import { actionFor, canMove, newGame, targetBuilding, updateGame } from "./model.js";

describe("quintal experimental", () => {
  test("coleta tem intervalo e melhoria consome pedras", () => {
    const game = newGame();
    actionFor(game, "stones", 100);
    expect(game.stones).toBe(110);
    expect(actionFor(game, "stones", 101)).toContain("aguarde");
    expect(game.stones).toBe(110);
    actionFor(game, "townhall", 102);
    expect(game.stones).toBe(60);
    expect(game.townhallLevel).toBe(2);
    expect(actionFor(game, "townhall", 103)).toContain("100 pedras");
    expect(game.townhallLevel).toBe(2);
    actionFor(game, "stones", 8100);
    expect(game.stones).toBe(90);
  });

  test("incubação consome gosma e conclui apenas uma vez", () => {
    const game = newGame();
    actionFor(game, "hatchery", 100);
    expect(game.goo).toBe(10);
    expect(actionFor(game, "hatchery", 101)).toContain("incubação");
    expect(updateGame(game, 8099)).toBe("");
    expect(game.monsters).toBe(0);
    expect(updateGame(game, 8100)).toContain("nasceu");
    updateGame(game, 9000);
    expect(game.monsters).toBe(1);
    expect(actionFor(game, "hatchery", 9000)).toContain("30 de gosma");
  });

  test("colisão e seleção respeitam distância e direção", () => {
    expect(canMove(0, 8)).toBe(false);
    expect(canMove(11, 0)).toBe(false);
    expect(canMove(0, 0)).toBe(true);
    expect(targetBuilding(0, 0, 0)).toBeUndefined();
    expect(targetBuilding(0, 5, 0)?.id).toBe("townhall");
    expect(targetBuilding(0, 5, Math.PI)).toBeUndefined();
  });
});
