import { expect, test } from "bun:test";
import { GRAPHICS_PROFILES, stageLayout } from "../public/play/graphics.js";
import { limitRufflePixelRatio } from "../src/scripts/ruffle-pixel-ratio.mjs";

test("caps the Ruffle backbuffer on dense screens while preserving the Flash layout minimum", () => {
  const sharp = stageLayout(1440, 900, 2, GRAPHICS_PROFILES.sharp)!;
  const performance = stageLayout(1440, 900, 2, GRAPHICS_PROFILES.performance)!;
  expect(sharp.stageWidth * sharp.stageHeight * 4).toBe(5_184_000);
  expect(performance.stageWidth * performance.stageHeight).toBeCloseTo(650_000, -3);
  expect(performance).toEqual(stageLayout(1440, 900, 1, GRAPHICS_PROFILES.performance));
  expect(performance.gameScale).toBe(1);
});

test("keeps a narrow portrait viewport inside its bounds", () => {
  const layout = stageLayout(390, 760, 3, GRAPHICS_PROFILES.performance)!;
  expect(layout.stageWidth).toBe(760);
  expect(layout.stageHeight).toBe(760);
  expect(layout.stageWidth * layout.displayScale).toBeCloseTo(390);
  expect(layout.stageHeight * layout.displayScale).toBeLessThan(760);
});

test("caps both wasm bindings without changing the browser's reported pixel ratio", () => {
  const upstream = "{__wbg_devicePixelRatio_a:function(A){return A.devicePixelRatio}," +
    "__wbg_devicePixelRatio_b:function(A){return a(A).devicePixelRatio}}";
  const bindings = Function("globalThis", "a", `return ${limitRufflePixelRatio(upstream)}`)(
    { bymrRufflePixelRatioLimit: 1 }, (target: object) => target,
  );
  const display = { devicePixelRatio: 3 };
  expect(bindings.__wbg_devicePixelRatio_a(display)).toBe(1);
  expect(bindings.__wbg_devicePixelRatio_b(display)).toBe(1);
  expect(bindings.__wbg_devicePixelRatio_a({ devicePixelRatio: 0.8 })).toBe(0.8);
  expect(display.devicePixelRatio).toBe(3);
  expect(() => limitRufflePixelRatio("")).toThrow(/binding changed/);
});

test("respects the pixel budget when the Flash layout minimum fits", () => {
  const layout = stageLayout(1440, 900, 1, GRAPHICS_PROFILES.performance)!;
  expect(layout.stageWidth * layout.stageHeight).toBeCloseTo(650_000, -3);
  expect(layout.stageWidth * layout.displayScale).toBeLessThanOrEqual(1440);
  expect(layout.stageHeight * layout.displayScale).toBeGreaterThan(899);
});
