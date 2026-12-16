// Expected refusals are values made by functions and recognized by a type
// guard (docs/architecture/code.md); `code` is the API's error code
// (specs/007-studio/contracts/api.md).

export type RefusalCode =
  | "invalid-request"
  | "unauthenticated"
  | "not-found"
  | "stale-version"
  | "stale-selection"
  | "file-too-large"
  | "library-full"
  | "unsupported-file"
  | "invalid-file-name"
  | "operation-conflict"
  | "round-writing"
  | "round-failed"
  | "step-finished"
  | "step-waiting"
  | "not-an-input"
  | "required-input"
  | "inputs-require-review"
  | "no-revision-skill"
  | "round-not-failed"
  | "flow-run-going"
  | "flow-already-ran"
  | "requirements-unmet"
  | "invalid-value"
  | "workspace-invalid"
  | "account-exists"
  | "unknown-account"
  | "invalid-password"
  | "not-a-member"
  | "execution-run-going"
  | "role-required"
  | "restart-mode-unavailable"
  | "artifact-archived"
  | "artifact-busy"
  | "artifact-not-archived"
  | "flow-run-superseded"
  | "flow-run-not-newest"
  | "step-not-finished"
  | "artifact-frozen";

export type Refusal = Readonly<{
  kind: "refusal";
  code: RefusalCode;
  message: string;
  problems?: readonly string[];
}>;

export const refusal = (
  code: RefusalCode,
  message: string,
  problems?: readonly string[],
): Refusal => ({
  kind: "refusal",
  code,
  message,
  ...(problems === undefined ? {} : { problems }),
});

export const isRefusal = (value: unknown): value is Refusal =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "refusal";
