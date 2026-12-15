// What reading and writing content by hash answers: values, never thrown
// (docs/architecture/code.md).
import { contentHashPattern } from "@quatilo/contracts";

/** Whether a value is `sha256:` and 64 lowercase hexadecimal characters. */
export const isContentHash = (value: string): boolean =>
  contentHashPattern.test(value);

export type ContentRead =
  | Readonly<{ kind: "found"; bytes: Uint8Array }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "mismatch" }>
  | Readonly<{ kind: "failed"; reason: string }>;

export type ContentWrite =
  | Readonly<{ kind: "written"; hash: string }>
  | Readonly<{ kind: "failed"; reason: string }>;
