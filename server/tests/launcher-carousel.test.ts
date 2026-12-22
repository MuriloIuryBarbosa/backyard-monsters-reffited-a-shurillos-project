import { beforeEach, expect, mock, test } from "bun:test";
import { Status } from "../src/enums/StatusCodes.js";

type Slot = {
  slot: number; active: boolean; title: string; subtitle: string; linkUrl: string;
  linkText: string; imageBase64: string | null; revision: number;
};
let slots: Slot[];
const metadata = ({ imageBase64, ...slide }: Slot) => ({ ...slide, hasImage: imageBase64 !== null });
const execute = mock(async (sql: string, args: unknown[]) => {
  if (sql.includes('FROM bym."user"')) return args[0] === 1 ? [{ userid: 1 }] : [];
  if (sql.startsWith("UPDATE bym.launcher_carousel")) {
    const row = slots.find((slide) => slide.slot === args[8] && slide.revision === args[9]);
    if (!row) return [];
    Object.assign(row, { active: args[0], title: args[1], subtitle: args[2], linkUrl: args[3], linkText: args[4] });
    if (args[5]) row.imageBase64 = args[6] as string | null;
    row.revision++;
    return [metadata(row)];
  }
  if (sql.startsWith("SELECT image_base64")) {
    const row = slots.find((slide) => slide.slot === args[0] && slide.revision === args[1] &&
      (slide.active || args[2]) && slide.imageBase64 !== null);
    return row ? [{ imageBase64: row.imageBase64 }] : [];
  }
  return slots.filter((slide) => slide.active || args[0]).map(metadata);
});

mock.module("../src/server.js", () => ({
  postgres: { em: { getConnection: () => ({ execute }), transactional: async (work: (em: { execute: typeof execute }) => Promise<unknown>) => work({ execute }) } },
  redis: {},
}));

const { carouselSlotSchema, carouselUpdateSchema, validCarouselImage, launcherCarousel, launcherCarouselImage, updateCarouselSlot } =
  await import("../src/services/launcher/carousel.js");

const picture = (await Bun.file(new URL("../../client/images/2169_inferno_lava1_inferno_lava1.jpg", import.meta.url)).bytes()).toBase64();
const update = { revision: 1, active: true, title: "Novidade", subtitle: "Texto", linkUrl: "https://example.com/news", linkText: "Leia mais" };

beforeEach(() => {
  slots = Array.from({ length: 5 }, (_, index) => ({ slot: index + 1, active: index === 0,
    title: index === 0 ? "Bem-vindo" : "", subtitle: "", linkUrl: "", linkText: "", imageBase64: index === 0 ? picture : null, revision: 1 }));
  execute.mockClear();
});

test("carousel limits slots, requires titles on visible slides and accepts only web links and bounded JPEGs", () => {
  expect(carouselSlotSchema.safeParse(5).success).toBe(true);
  expect(carouselSlotSchema.safeParse(6).success).toBe(false);
  expect(carouselUpdateSchema.safeParse({ ...update, title: " " }).success).toBe(false);
  expect(carouselUpdateSchema.safeParse({ ...update, active: false, title: "" }).success).toBe(true);
  expect(carouselUpdateSchema.safeParse({ ...update, linkUrl: "file:///C:/Windows" }).success).toBe(false);
  expect(carouselUpdateSchema.safeParse({ ...update, linkUrl: "https://name:secret@example.com" }).success).toBe(false);
  expect(carouselUpdateSchema.safeParse({ ...update, linkUrl: "https:example.com" }).success).toBe(false);
  expect(validCarouselImage(picture)).toBe(true);
  expect(validCarouselImage("a".repeat(800_004))).toBe(false);
  expect(carouselUpdateSchema.safeParse({ ...update, imageBase64: "not a jpeg" }).success).toBe(false);
  expect(carouselUpdateSchema.safeParse({ ...update, imageBase64: picture }).success).toBe(true);
});

test("public carousel exposes only visible metadata and versioned images", async () => {
  expect((await launcherCarousel()).slides).toEqual([metadata(slots[0])]);
  expect((await launcherCarousel(true)).slides).toHaveLength(5);
  expect(await launcherCarouselImage(1, 1)).toEqual({ imageBase64: picture });
  await expect(launcherCarouselImage(1, 2)).rejects.toMatchObject({ status: Status.NOT_FOUND });
  slots[0].active = false;
  expect((await launcherCarousel()).slides).toHaveLength(0);
  await expect(launcherCarouselImage(1, 1)).rejects.toMatchObject({ status: Status.NOT_FOUND });
  expect(await launcherCarouselImage(1, 1, true)).toEqual({ imageBase64: picture });
});

test("only moderation can save, revisions prevent overwrites, and update may preserve or remove an image", async () => {
  await expect(updateCarouselSlot(2, 1, update)).rejects.toMatchObject({ status: Status.FORBIDDEN });
  expect(slots[0].revision).toBe(1);
  expect(await updateCarouselSlot(1, 1, update)).toMatchObject({ title: "Novidade", revision: 2, hasImage: true });
  await expect(updateCarouselSlot(1, 1, update)).rejects.toMatchObject({ status: Status.CONFLICT });
  expect(await updateCarouselSlot(1, 1, { ...update, revision: 2, imageBase64: null })).toMatchObject({ revision: 3, hasImage: false });
  expect(await updateCarouselSlot(1, 2, { ...update, imageBase64: picture })).toMatchObject({ slot: 2, active: true, hasImage: true });
  expect((await launcherCarousel()).slides.map((slide) => slide.slot)).toEqual([1, 2]);
});
