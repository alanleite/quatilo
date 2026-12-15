// Expected failures are values made by functions and recognized by type
// guards; nothing here is thrown (docs/architecture/code.md).
import type { Refusal } from "@quatilo/contracts";

/** Why a call to `enqueueWork` stored none of its items. */
export type EnqueueRefusal =
  | Refusal
  | Readonly<{
      category: "not-work" | "duplicate";
      id: string;
      type: string;
    }>;

/** A call to `enqueueWork` was refused; none of its items was stored. */
export type WorkRefused = Readonly<{
  kind: "work-refused";
  refusal: EnqueueRefusal;
}>;

export const workRefused = (refusal: EnqueueRefusal): WorkRefused => ({
  kind: "work-refused",
  refusal,
});

export const isWorkRefused = (value: unknown): value is WorkRefused =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "work-refused";
