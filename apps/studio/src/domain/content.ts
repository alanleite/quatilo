// What reading content by hash answers, as values.
export type ContentRead =
  | Readonly<{ kind: "found"; bytes: Uint8Array }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "mismatch" }>
  | Readonly<{ kind: "failed"; reason: string }>;
