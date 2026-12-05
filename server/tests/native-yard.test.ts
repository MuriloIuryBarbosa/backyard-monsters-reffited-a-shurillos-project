import { expect, test } from "bun:test";
import {
  collectibleAmount, collectorResource, layoutRevision, positionOf, swapPositions,
} from "../src/services/base/nativeYardRules.js";
import type { BuildingDataMap } from "../src/types/BuildingData.js";

test("swaps complete footprints across legacy coordinate formats without changing building state", () => {
  const yard: BuildingDataMap = {
    "1": { id: 1, t: 1, x: 10, y: 20, X: 10, Y: 20, l: 3, st: 400 },
    "2": { id: 2, t: 21, x: 125, y: 250, fort: 2 },
    "3": { id: 3, t: 14, x: 0, y: 0 },
  };
  const swapped = swapPositions(yard, "1", "2")!;
  expect(swapped["1"]).toEqual({ ...yard["1"], x: 125, y: 250, X: 125, Y: 250 });
  expect(swapped["2"]).toEqual({ ...yard["2"], x: 10, y: 20, X: 10, Y: 20 });
  expect(swapped["3"]).toEqual(yard["3"]);
  expect(positionOf(yard["1"])).toEqual({ x: 10, y: 20 });
  expect(swapPositions(yard, "1", "3")).toBeUndefined();
  expect(swapPositions(yard, "1", "1")).toBeUndefined();
  expect(swapPositions(yard, "1", "0")).toBeUndefined();
});

test("only collects stored resources that fit in the yard's current capacity", () => {
  const collector = { id: 2, t: 1, x: 0, y: 0, st: 200 };
  expect(collectorResource(1)).toBe("r1");
  expect(collectorResource(5)).toBeUndefined();
  expect(collectibleAmount(collector, 9950, 10000)).toBe(50);
  expect(collectibleAmount(collector, 10000, 10000)).toBe(0);
  expect(collectibleAmount(collector, 15000, 10000)).toBe(0);
  expect(collectibleAmount({ ...collector, st: -500 }, 0, 10000)).toBe(0);
});

test("layout revisions survive JSONB key reordering and change after a collection", () => {
  const yard = { "1": { id: 1, t: 1, x: 10, y: 20, st: 200 } };
  expect(layoutRevision({ "1": { st: 200, x: 10, id: 1, y: 20, t: 1 } })).toBe(layoutRevision(yard));
  expect(layoutRevision({ "1": { ...yard["1"], st: 0 } })).not.toBe(layoutRevision(yard));
  expect(positionOf({ ...yard["1"], x: 1e8 })).toBeUndefined();
});
