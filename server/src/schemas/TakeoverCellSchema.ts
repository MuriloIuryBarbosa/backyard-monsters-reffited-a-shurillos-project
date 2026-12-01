import z from "zod";

const resourceAmount = z.number().int().positive();
const resourcePayment = z.object({ r1: resourceAmount, r2: resourceAmount, r3: resourceAmount, r4: resourceAmount });

export const TakeoverCellSchema = z.object({
  /**
   * The base ID of the base to takeover.
   * @type {string}
   */
  baseid: z.string(),

  /**
   * The resources to be used for the takeover, transformed from a JSON string to an object.
   * @type {object | undefined}
   */
  resources: z
    .string()
    .transform((res) => JSON.parse(res))
    .pipe(resourcePayment)
    .optional(),

  /**
   * The amount of shiny to be used for the takeover, transformed from a string to a number.
   * @type {number | undefined}
   */
  shiny: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(resourceAmount)
    .optional(),
}).refine(({ resources, shiny }) => (resources !== undefined) !== (shiny !== undefined));
