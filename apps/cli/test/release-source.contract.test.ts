import { releaseSourceContract } from "../src/testing/release-source.contract";
import { createFakeReleaseSource } from "../src/testing/release-source.fake";

releaseSourceContract("fake", async () => {
  const input = {
    root: "/versions",
    repository: "example/quatilo",
    platform: "linux-x64" as const,
    commit: "a".repeat(40),
    index: new Uint8Array([1]),
    evidence: new Uint8Array([2]),
    archive: new Uint8Array([3]),
  };
  return {
    source: createFakeReleaseSource(input),
    request: {
      ...input,
      selection: { kind: "channel", channel: "stable" } as const,
    },
    newestCommit: input.commit,
    close: async () => {},
  };
});
