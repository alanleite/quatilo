import { stableVersionPattern } from "@quatilo/release-schema";
import type { BuildVersion } from "../domain/version";

declare const QUATILO_VERSION: string | undefined;
declare const QUATILO_COMMIT: string | undefined;
declare const QUATILO_TIMESTAMP: string | undefined;

/** The version the release build stamped into this executable; a source checkout has none. */
export function runningVersion(): BuildVersion {
  const version = typeof QUATILO_VERSION === "string" ? QUATILO_VERSION : "";
  const commit = typeof QUATILO_COMMIT === "string" ? QUATILO_COMMIT : "";
  const timestamp =
    typeof QUATILO_TIMESTAMP === "string" ? QUATILO_TIMESTAMP : "";
  if (
    !/^[0-9a-f]{40}$/.test(commit) ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(timestamp) ||
    (version !== "" && !stableVersionPattern.test(version))
  )
    return { kind: "source" };
  return { kind: "release", version: version || null, commit, timestamp };
}
