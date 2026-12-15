// Expected failures are values made by functions and recognized by type
// guards; nothing here is thrown (docs/architecture/code.md).
import type { Refusal } from "@quatilo/contracts";

/** Why a call to `writeFacts` stored none of its facts. */
export type WriteRefusal =
  | Refusal
  | Readonly<{
      category: "not-a-fact" | "duplicate";
      id: string;
      type: string;
    }>;

/** A call to `writeFacts` was refused; none of its facts was stored. */
export type FactWriteRefused = Readonly<{
  kind: "fact-write-refused";
  refusal: WriteRefusal;
}>;

/** The fact a reader stopped at. */
export type StoppedAt = Readonly<{
  order: number;
  id?: string;
  type?: string;
  version?: number;
}>;

/**
 * A reader stopped before a fact: the contract refused it (`refused`), or the
 * handler failed with something other than a lost connection
 * (`handler-failed`, with the handler's error as `cause`). Its position stays
 * before that fact.
 */
export type ReaderStopped = Readonly<{
  kind: "reader-stopped";
  reason: "refused" | "handler-failed";
  reader: string;
  fact: StoppedAt;
  refusal?: Refusal;
  cause?: unknown;
}>;

export type FactReadRefused = Readonly<{
  kind: "fact-read-refused";
  fact: StoppedAt;
  refusal: Refusal;
}>;

function hasKind(value: unknown, kind: string): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === kind
  );
}

export const factWriteRefused = (refusal: WriteRefusal): FactWriteRefused => ({
  kind: "fact-write-refused",
  refusal,
});

export const isFactWriteRefused = (value: unknown): value is FactWriteRefused =>
  hasKind(value, "fact-write-refused");

export const readerStopped = (
  details: Omit<ReaderStopped, "kind">,
): ReaderStopped => ({ kind: "reader-stopped", ...details });

export const isReaderStopped = (value: unknown): value is ReaderStopped =>
  hasKind(value, "reader-stopped");

export const isFactReadRefused = (value: unknown): value is FactReadRefused =>
  hasKind(value, "fact-read-refused");
