import { isReleasePlatform, type Manifest, readManifest } from "./manifest";
import { stableVersionPattern } from "./version";

export type Bundle = Readonly<{
  archive: string;
  digest: string;
  manifest: Manifest;
}>;

export type Release = Readonly<{
  /** The stable version `vX.Y.Z`, also the release's tag; absent for a test build. */
  version?: string;
  commit: string;
  timestamp: string;
  bundles: Readonly<{
    "darwin-arm64": Bundle;
    "linux-x64": Bundle;
    "linux-arm64"?: Bundle;
  }>;
}>;

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function bundle(value: unknown, platform: Manifest["platform"]): Bundle | null {
  if (
    !object(value) ||
    Object.keys(value).length !== 3 ||
    !["archive", "digest", "manifest"].every((key) =>
      Object.hasOwn(value, key),
    ) ||
    typeof value.archive !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*\.tar\.gz$/.test(value.archive) ||
    typeof value.digest !== "string" ||
    !/^sha256:[0-9a-f]{64}$/.test(value.digest)
  )
    return null;
  const manifest = readManifest(value.manifest);
  return manifest.kind === "manifest" && manifest.value.platform === platform
    ? { archive: value.archive, digest: value.digest, manifest: manifest.value }
    : null;
}

export function readRelease(
  value: unknown,
):
  | Readonly<{ kind: "release"; value: Release }>
  | Readonly<{ kind: "invalid" }> {
  if (!object(value)) return { kind: "invalid" };
  const versioned = Object.hasOwn(value, "version");
  const version = versioned ? value.version : undefined;
  if (
    Object.keys(value).length !== (versioned ? 4 : 3) ||
    !["commit", "timestamp", "bundles"].every((key) =>
      Object.hasOwn(value, key),
    ) ||
    (versioned &&
      (typeof version !== "string" || !stableVersionPattern.test(version))) ||
    typeof value.commit !== "string" ||
    typeof value.timestamp !== "string" ||
    !object(value.bundles) ||
    !Object.keys(value.bundles).every(isReleasePlatform) ||
    !Object.hasOwn(value.bundles, "darwin-arm64") ||
    !Object.hasOwn(value.bundles, "linux-x64")
  )
    return { kind: "invalid" };
  const mac = bundle(value.bundles["darwin-arm64"], "darwin-arm64");
  const linux = bundle(value.bundles["linux-x64"], "linux-x64");
  const hasArm = Object.hasOwn(value.bundles, "linux-arm64");
  const arm = hasArm
    ? bundle(value.bundles["linux-arm64"], "linux-arm64")
    : null;
  if (!mac || !linux || (hasArm && !arm)) return { kind: "invalid" };
  const bundles = arm ? [mac, linux, arm] : [mac, linux];
  if (
    new Set(bundles.map(({ archive }) => archive)).size !== bundles.length ||
    bundles.some(
      ({ manifest }) =>
        manifest.commit !== value.commit ||
        manifest.timestamp !== value.timestamp ||
        manifest.schema !== mac.manifest.schema ||
        manifest.version !== version,
    )
  )
    return { kind: "invalid" };
  return {
    kind: "release",
    value: {
      ...(typeof version === "string" ? { version } : {}),
      commit: value.commit,
      timestamp: value.timestamp,
      bundles: {
        "darwin-arm64": mac,
        "linux-x64": linux,
        ...(arm ? { "linux-arm64": arm } : {}),
      },
    },
  };
}
