import type { ApiRefusal, Json } from "../../domain/api.ts";
import type { Drafts } from "../../domain/fields.ts";
import { leavingSaves, type StepPage } from "../../domain/step-page.ts";

export type InputSave = (
  field: string,
  version: number,
  value: Json,
) => Promise<ApiRefusal | null>;

export function saveLeftInputs(
  page: StepPage | null,
  drafts: Drafts,
  save: InputSave,
): Promise<readonly (ApiRefusal | null)[]> {
  const version = page?.version ?? null;
  if (page === null || version === null) return Promise.resolve([]);
  return Promise.all(
    leavingSaves(page, drafts).map((pending) =>
      save(pending.field, version, pending.value),
    ),
  );
}
