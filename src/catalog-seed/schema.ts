// Seed_File schema (catalog-respondent design "Seed core").
// Imports only zod and the Normalized_DOI rule.
import { z } from "zod";
import { normalizeDoi } from "@/agents/literature/doi";

const text = () => z.string().trim().min(1);

export const seedFileSchema = z
  .strictObject({
    name: text(),
    construct_name: text(),
    citation: text(),
    doi: text().refine((v) => normalizeDoi(v) !== null, { message: "not a DOI" }),
    license: z.literal("open"),
    verification_note: text(),
    dimensions: z.array(z.strictObject({ name: text(), definition: text() })).min(1),
    response_format: z.strictObject({
      min_option: z.number().int(),
      max_option: z.number().int(),
      options: z.array(z.strictObject({ value: z.number().int(), label: text() })).min(2),
    }),
    items: z
      .array(
        z.strictObject({
          id: text(),
          text: text(),
          dimension: text(),
          reverse_keyed: z.boolean().optional(),
        }),
      )
      .min(1),
  })
  .superRefine((file, ctx) => {
    const dimNames = new Set<string>();
    file.dimensions.forEach((d, i) => {
      if (dimNames.has(d.name)) {
        ctx.addIssue({ code: "custom", path: ["dimensions", i, "name"], message: "duplicate dimension name" });
      }
      dimNames.add(d.name);
    });

    const ids = new Set<string>();
    file.items.forEach((item, i) => {
      if (ids.has(item.id)) {
        ctx.addIssue({ code: "custom", path: ["items", i, "id"], message: "duplicate item id" });
      }
      ids.add(item.id);
      if (!dimNames.has(item.dimension)) {
        ctx.addIssue({
          code: "custom",
          path: ["items", i, "dimension"],
          message: "dimension is not in dimensions",
        });
      }
    });

    const values = new Set<number>();
    file.response_format.options.forEach((o, i) => {
      if (values.has(o.value)) {
        ctx.addIssue({
          code: "custom",
          path: ["response_format", "options", i, "value"],
          message: "duplicate option value",
        });
      }
      values.add(o.value);
    });
    const all = file.response_format.options.map((o) => o.value);
    if (file.response_format.min_option !== Math.min(...all)) {
      ctx.addIssue({
        code: "custom",
        path: ["response_format", "min_option"],
        message: "min_option is not the smallest option value",
      });
    }
    if (file.response_format.max_option !== Math.max(...all)) {
      ctx.addIssue({
        code: "custom",
        path: ["response_format", "max_option"],
        message: "max_option is not the largest option value",
      });
    }
  });

export type SeedFile = z.infer<typeof seedFileSchema>;
