import z from "zod";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { postgres } from "../../server.js";
import { withNewsModerator } from "./news.js";

export const carouselSlotSchema = z.coerce.number().int().min(1).max(5);
export const carouselRevisionSchema = z.coerce.number().int().positive().max(2_147_483_647);

const isWebLink = (value: string) => {
  if (!value) return true;
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
};

// The launcher converts selected pictures to bounded JPEGs. Check the encoded
// size and JPEG frame dimensions before storing pictures for other players.
export function validCarouselImage(value: string): boolean {
  if (!value || value.length > 800_000) return false;
  const data = Buffer.from(value, "base64");
  if (data.toString("base64") !== value || data.length < 12 || data[0] !== 0xff || data[1] !== 0xd8 ||
    data[data.length - 2] !== 0xff || data[data.length - 1] !== 0xd9) return false;

  let offset = 2;
  while (offset + 4 <= data.length) {
    if (data[offset++] !== 0xff) return false;
    while (offset < data.length && data[offset] === 0xff) offset++;
    const marker = data[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > data.length) return false;
    const length = data.readUInt16BE(offset);
    if (length < 2 || offset + length > data.length) return false;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 8 || data[offset + 2] !== 8) return false;
      const height = data.readUInt16BE(offset + 3);
      const width = data.readUInt16BE(offset + 5);
      return width > 0 && height > 0 && width <= 1600 && height <= 1000;
    }
    offset += length;
  }
  return false;
}

const text = (max: number) => z.string().trim().max(max).refine((value) => !value.includes("\u0000"));
export const carouselUpdateSchema = z.strictObject({
  revision: z.number().int().positive().max(2_147_483_647),
  active: z.boolean(),
  title: text(90).refine((value) => !/[\r\n]/.test(value)),
  subtitle: text(300),
  linkUrl: text(2048).refine(isWebLink, "Informe um link HTTP ou HTTPS válido."),
  linkText: text(32).refine((value) => !/[\r\n]/.test(value)),
  imageBase64: z.string().max(800_000).refine(validCarouselImage, "Imagem JPEG inválida ou grande demais.").nullable().optional(),
}).refine((value) => !value.active || value.title.length > 0, "Informe o título do slot ativo.");

const columns = `slot, active, title, subtitle, link_url AS "linkUrl", link_text AS "linkText",
  image_base64 IS NOT NULL AS "hasImage", revision`;

type CarouselSlot = {
  slot: number; active: boolean; title: string; subtitle: string;
  linkUrl: string; linkText: string; hasImage: boolean; revision: number;
};

export async function launcherCarousel(includeInactive = false) {
  const slides = await postgres.em.getConnection().execute<CarouselSlot[]>(`SELECT ${columns}
    FROM bym.launcher_carousel WHERE active OR ? ORDER BY slot`, [includeInactive]);
  return { slides };
}

export async function launcherCarouselImage(slot: number, revision: number, includeInactive = false) {
  const [image] = await postgres.em.getConnection().execute<{ imageBase64: string }[]>(`SELECT image_base64 AS "imageBase64"
    FROM bym.launcher_carousel WHERE slot = ? AND revision = ? AND (active OR ?) AND image_base64 IS NOT NULL`,
  [slot, revision, includeInactive]);
  if (!image) throw new ClientSafeError({ status: Status.NOT_FOUND, message: "Imagem indisponível.", data: {} });
  return image;
}

export const updateCarouselSlot = (actor: number, slot: number, update: z.infer<typeof carouselUpdateSchema>) =>
  withNewsModerator(actor, async (em) => {
    const [slide] = await em.execute<CarouselSlot[]>(`UPDATE bym.launcher_carousel
      SET active = ?, title = ?, subtitle = ?, link_url = ?, link_text = ?,
        image_base64 = CASE WHEN ? THEN ? ELSE image_base64 END,
        revision = revision + 1, updated_by = ?, updated_at = clock_timestamp()
      WHERE slot = ? AND revision = ? RETURNING ${columns}`,
    [update.active, update.title, update.subtitle, update.linkUrl, update.linkText,
      update.imageBase64 !== undefined, update.imageBase64 ?? null, actor, slot, update.revision]);
    if (!slide) throw new ClientSafeError({ status: Status.CONFLICT,
      message: "Este slot foi alterado. Atualize a lista antes de salvar novamente.", data: {} });
    return slide;
  });
