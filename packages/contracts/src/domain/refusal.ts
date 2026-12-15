import type { z } from "zod";

/** The four ways an event can be refused (FR-010). */
export type RefusalCategory =
  | "unknown-type"
  | "unknown-version"
  | "invalid-envelope"
  | "invalid-payload";

export interface RefusalIssue {
  /** The offending field, such as `actor.kind` or `payload.instructions`; empty for the whole event. */
  path: string;
  message: string;
}

export interface Refusal {
  category: RefusalCategory;
  /** Present when the input's `id` is a string. */
  id?: string;
  /** Present when the input's `type` is a string. */
  type?: string;
  /** Present when the input's `version` is an integer. */
  version?: number;
  issues: RefusalIssue[];
  /** Present only when a converter failed: the step that failed. */
  conversion?: { from: number; to: number };
}

export type ValidationResult<E> =
  | { ok: true; event: E }
  | { ok: false; refusal: Refusal };

function joinPath(prefix: string, segments: readonly PropertyKey[]): string {
  return [prefix, ...segments.map(String)].filter(Boolean).join(".");
}

/**
 * Maps Zod issues to refusal issues. An unknown key becomes one issue per key,
 * so every issue names its field.
 */
export function issuesFromZod(error: z.ZodError, prefix = ""): RefusalIssue[] {
  return error.issues.flatMap((issue) => {
    if (issue.code === "unrecognized_keys") {
      return issue.keys.map((key) => ({
        path: joinPath(prefix, [...issue.path, key]),
        message: `unknown field "${key}"`,
      }));
    }
    return [{ path: joinPath(prefix, issue.path), message: issue.message }];
  });
}

/** The readable identity of an input, for refusals. */
export function identityOf(
  input: Record<string, unknown>,
): Pick<Refusal, "id" | "type" | "version"> {
  return {
    ...(typeof input.id === "string" ? { id: input.id } : {}),
    ...(typeof input.type === "string" ? { type: input.type } : {}),
    ...(Number.isInteger(input.version)
      ? { version: input.version as number }
      : {}),
  };
}
