import { LockMode } from "@mikro-orm/core";
import z from "zod";
import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { permissionErr } from "../../errors/errors.js";
import { postgres } from "../../server.js";
import type { PostgresEM } from "../../types/PostgresEM.js";

export const plannerYard = z.enum([BaseType.MAIN, BaseType.INFERNO]).default(BaseType.MAIN);
type PlannerYard = z.infer<typeof plannerYard>;

const slotId = z.union([z.number(), z.string().regex(/^\d+$/)]).transform(Number).pipe(z.number().int().min(0).max(9));
const templateData = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); }
  catch { return null; }
}, z.record(z.string(), z.object({
  x: z.number().int(), y: z.number().int(), id: z.number().int().nonnegative(), type: z.number().int().positive(),
}))).transform((data) => JSON.stringify(data));

export const plannerTemplateInput = z.object({
  yard: plannerYard,
  slotid: slotId,
  name: z.string().max(100),
  data: templateData,
});

async function findPlannerSave(em: PostgresEM, user: User, yard: PlannerYard, lock = false) {
  const reference = yard === BaseType.INFERNO ? user.infernosave : user.save;
  if (!reference) throw permissionErr();
  const save = await em.findOne(Save, {
    basesaveid: reference.basesaveid, userid: user.userid, saveuserid: user.userid, type: yard,
  }, { refresh: true, ...(lock && { lockMode: LockMode.PESSIMISTIC_WRITE }) });
  if (!save) throw permissionErr();
  return save;
}

function readStoredTemplates(save: Save) {
  const templates = Array.isArray(save.savetemplate) ? save.savetemplate : [];
  return templates.flatMap((entry) => {
    const parsed = plannerTemplateInput.safeParse(entry);
    if (!parsed.success) return [];
    const { slotid, name, data } = parsed.data;
    return [{ slotid, name, data }];
  });
}

export async function getYardTemplates(user: User, yard: PlannerYard) {
  return readStoredTemplates(await findPlannerSave(postgres.em, user, yard));
}

export async function saveYardTemplate(user: User, input: z.infer<typeof plannerTemplateInput>) {
  return postgres.em.transactional(async (em) => {
    const save = await findPlannerSave(em, user, input.yard, true);
    const stored = Array.isArray(save.savetemplate) ? save.savetemplate : [];
    const templates = stored.filter((template) => template == null || Number(template.slotid) !== input.slotid);
    templates.push({ slotid: input.slotid, name: input.name, data: input.data });
    save.savetemplate = templates;
    return readStoredTemplates(save);
  });
}
