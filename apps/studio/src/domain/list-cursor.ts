import { z } from "zod";

const instant = z
  .string()
  .regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/)
  .refine(
    (value) =>
      !value.startsWith("0000-") &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 19) === value.slice(0, 19),
  );

const filtersSchema = z.strictObject({
  archive: z.enum(["active", "archived", "all"]),
  flow: z.string().min(1).max(255).nullable(),
  step: z.string().min(1).max(255).nullable(),
  needsMe: z.boolean(),
  executionStopped: z.boolean().optional(),
  updatedSince: z.string().nullable(),
  tag: z.string().min(1).max(255).nullable().optional(),
  finishedFlow: z.string().min(1).max(255).nullable().optional(),
});

const cursorSchema = z.strictObject({
  version: z.literal(1),
  position: z.strictObject({ createdAt: instant, id: z.uuid() }),
  filters: filtersSchema,
});

export type ListFilters = z.infer<typeof filtersSchema>;
export type ListPosition = z.infer<typeof cursorSchema>["position"];

export function encodeCursor(position: ListPosition, filters: ListFilters) {
  return btoa(JSON.stringify({ version: 1, position, filters }));
}

export function parseCursor(
  encoded: string,
  filters: ListFilters,
): ListPosition | null {
  if (encoded.length > 4096) return null;
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(atob(encoded)));
    if (!parsed.success) return null;
    const got = parsed.data.filters;
    if (
      got.archive !== filters.archive ||
      got.flow !== filters.flow ||
      got.step !== filters.step ||
      got.needsMe !== filters.needsMe ||
      (got.executionStopped ?? false) !== (filters.executionStopped ?? false) ||
      got.updatedSince !== filters.updatedSince ||
      (got.tag ?? null) !== (filters.tag ?? null) ||
      (got.finishedFlow ?? null) !== (filters.finishedFlow ?? null)
    )
      return null;
    return parsed.data.position;
  } catch {
    return null;
  }
}
