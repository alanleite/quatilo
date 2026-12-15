import type { Manifest } from "./domain/manifest";

export type ArchiveReader = Readonly<{
  read: (
    bytes: Uint8Array,
    manifest: Manifest,
    expectedDigest: string,
  ) => Promise<
    | Readonly<{ kind: "files"; files: ReadonlyMap<string, Uint8Array> }>
    | Readonly<{ kind: "invalid" }>
  >;
}>;
