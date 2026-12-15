export { createArchiveReader } from "./adapters/archive-reader";
export { fingerprint } from "./adapters/fingerprint";
export type { Manifest, Platform } from "./domain/manifest";
export {
  isReleasePlatform,
  maximumArchiveEntries,
  maximumArchivePathBytes,
  maximumBundleBytes,
  maximumFileBytes,
  readManifest,
  releasePlatforms,
  releasePrograms,
  schemaFiles,
} from "./domain/manifest";
export type { Bundle, Release } from "./domain/release";
export { readRelease } from "./domain/release";
export type { ReleaseTag } from "./domain/version";
export {
  attestationRef,
  compareStableVersions,
  parseReleaseTag,
  releaseTag,
  stableVersionPattern,
  testTagPattern,
} from "./domain/version";
export type { ArchiveReader } from "./ports";
