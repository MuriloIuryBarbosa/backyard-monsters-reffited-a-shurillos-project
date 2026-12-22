import z from "zod";
import { ServerRole } from "../../database/models/user.model.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { postgres } from "../../server.js";
import type { PostgresEM } from "../../types/PostgresEM.js";

const publicLimit = 30;
const pageSize = 25;
export const newsDraftSchema = z.strictObject({
  title: z.string().trim().min(1).max(120).regex(/^[^\r\n\u0000]+$/),
  body: z.string().trim().min(1).max(4000).refine((body) => !body.includes("\u0000")),
});
const revision = z.number().int().positive().max(2_147_483_647);
export const newsChangeSchema = z.discriminatedUnion("action", [
  newsDraftSchema.extend({ action: z.literal("edit"), revision }),
  z.strictObject({ action: z.enum(["publish", "withdraw"]), revision }),
]);

const publishedDate = `to_char(published_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')`;
const moderationColumns = `id, title, body, revision, ${publishedDate} AS "publishedOn",
  floor(extract(epoch FROM updated_at))::float8 AS "updatedAt"`;

type PublicNewsArticle = { title: string; body: string; publishedOn: string };
type ModeratedNewsArticle = Omit<PublicNewsArticle, "publishedOn"> & {
  id: string; publishedOn: string | null; revision: number; updatedAt: number;
};

const legacyNews = Bun.file(new URL("../../config/launcher-news.json", import.meta.url));
const legacySchema = z.object({ articles: z.array(newsDraftSchema.extend({ publishedOn: z.iso.date() })).max(publicLimit) });

export async function launcherNews() {
  const [published, legacy] = await Promise.all([
    postgres.em.getConnection().execute<PublicNewsArticle[]>(`SELECT title, body, ${publishedDate} AS "publishedOn"
      FROM bym.launcher_news WHERE published_at IS NOT NULL ORDER BY published_at DESC, id DESC LIMIT ?`, [publicLimit]),
    legacyNews.json().then((value) => legacySchema.parse(value)),
  ]);
  const articles = [...published, ...legacy.articles]
    .sort((a, b) => b.publishedOn.localeCompare(a.publishedOn)).slice(0, publicLimit);
  return { articles };
}

export async function moderationNews(page: number) {
  const rows = await postgres.em.getConnection().execute<ModeratedNewsArticle[]>(`SELECT ${moderationColumns}
    FROM bym.launcher_news ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`, [pageSize + 1, (page - 1) * pageSize]);
  return { articles: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}

export function withNewsModerator<T>(actor: number, work: (em: PostgresEM) => Promise<T>) {
  return postgres.em.transactional(async (em) => {
    const [moderator] = await em.execute(`SELECT userid FROM bym."user"
      WHERE userid = ? AND server_role = ? AND NOT banned AND archived_at IS NULL FOR SHARE`, [actor, ServerRole.MODERATOR]);
    if (!moderator) throw new ClientSafeError({ status: Status.FORBIDDEN, message: "Esta função é exclusiva da moderação.", data: {} });
    return work(em);
  });
}

export const createNewsDraft = (actor: number, draft: z.infer<typeof newsDraftSchema>) =>
  withNewsModerator(actor, async (em) => {
    const [article] = await em.execute<ModeratedNewsArticle[]>(`INSERT INTO bym.launcher_news (id, title, body, created_by, updated_by)
      VALUES (?, ?, ?, ?, ?) RETURNING ${moderationColumns}`, [crypto.randomUUID(), draft.title, draft.body, actor, actor]);
    return article;
  });

export const changeNewsArticle = (actor: number, id: string, change: z.infer<typeof newsChangeSchema>) =>
  withNewsModerator(actor, async (em) => {
    let [current] = await em.execute<ModeratedNewsArticle[]>(`SELECT ${moderationColumns}
      FROM bym.launcher_news WHERE id = ? FOR UPDATE`, [id]);
    if (!current) throw new ClientSafeError({ status: Status.NOT_FOUND, message: "Notícia indisponível.", data: {} });

    const published = current.publishedOn !== null;
    if ((change.action === "publish" && published) || (change.action === "withdraw" && !published)) return current;
    if (current.revision !== change.revision || (change.action === "edit" && published)) {
      throw new ClientSafeError({ status: Status.CONFLICT,
        message: "A notícia mudou ou está publicada. Atualize a lista antes de editar.", data: {} });
    }

    if (change.action === "edit") {
      [current] = await em.execute<ModeratedNewsArticle[]>(`UPDATE bym.launcher_news
        SET title = ?, body = ?, revision = revision + 1, updated_by = ?, updated_at = clock_timestamp()
        WHERE id = ? RETURNING ${moderationColumns}`, [change.title, change.body, actor, id]);
    } else {
      [current] = await em.execute<ModeratedNewsArticle[]>(`UPDATE bym.launcher_news
        SET published_at = CASE WHEN ? THEN clock_timestamp() ELSE NULL END,
          revision = revision + 1, updated_by = ?, updated_at = clock_timestamp()
        WHERE id = ? RETURNING ${moderationColumns}`, [change.action === "publish", actor, id]);
    }
    return current;
  });
