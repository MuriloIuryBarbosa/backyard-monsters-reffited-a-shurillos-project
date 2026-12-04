import { expect, test } from "bun:test";
import { GRAPHICS_PROFILES, stageLayout } from "../public/play/graphics.js";

test("caps the physical render area on dense screens while preserving the Flash layout minimum", () => {
  const sharp = stageLayout(1440, 900, 2, GRAPHICS_PROFILES.sharp)!;
  const performance = stageLayout(1440, 900, 2, GRAPHICS_PROFILES.performance)!;
  expect(sharp.stageWidth * sharp.stageHeight * 4).toBe(5_184_000);
  expect(performance.stageWidth * performance.stageHeight * 4).toBe(1_824_000);
  expect(performance.gameScale).toBe(1);
});

test("keeps a narrow portrait viewport inside its bounds", () => {
  const layout = stageLayout(390, 760, 3, GRAPHICS_PROFILES.performance)!;
  expect(layout.stageWidth).toBe(760);
  expect(layout.stageHeight).toBe(600);
  expect(layout.stageWidth * layout.displayScale).toBeCloseTo(390);
  expect(layout.stageHeight * layout.displayScale).toBeLessThan(760);
});

test("respects the pixel budget when the Flash layout minimum fits", () => {
  const layout = stageLayout(1440, 900, 1, GRAPHICS_PROFILES.performance)!;
  expect(layout.stageWidth * layout.stageHeight).toBeCloseTo(650_000, -3);
  expect(layout.stageWidth * layout.displayScale).toBeLessThanOrEqual(1440);
  expect(layout.stageHeight * layout.displayScale).toBeGreaterThan(899);
});
