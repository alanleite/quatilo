import type { ReleasePoint, ReleaseSelection } from "./version";

export type StageInput = Readonly<{
  root: string;
  index: Uint8Array;
  evidence: Uint8Array;
  requireAttestation?: boolean;
  signingRepository?: string;
  archive: Uint8Array;
  repository: string;
  commit: string;
  platform: Platform;
}>;

export type StageResult =
  | Readonly<{ kind: "staged"; folder: string; schema: string; commit: string }>
  | Readonly<{ kind: "refused"; reason: string }>;

export type ReleaseRequest = Readonly<{
  root: string;
  repository: string;
  platform: Platform;
  /** Which release to look for; a transferred bundle (`--from`) has only one. */
  selection: ReleaseSelection;
}>;

/** A release a source found: what the stager verifies and stages, and how its index identifies it. */
export type FoundRelease = Readonly<{
  kind: "release";
  input: StageInput;
  identity: ReleasePoint;
}>;

type Platform = "darwin-arm64" | "linux-x64" | "linux-arm64";
