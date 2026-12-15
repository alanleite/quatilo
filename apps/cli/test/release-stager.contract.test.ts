import { releaseStagerContract } from "../src/testing/release-stager.contract";
import { createFakeReleaseStager } from "../src/testing/release-stager.fake";

releaseStagerContract("fake", async () => {
  const input = {
    root: "/releases",
    index: new Uint8Array([1]),
    evidence: new Uint8Array([2]),
    archive: new Uint8Array([3]),
    repository: "example/repository",
    commit: "a".repeat(40),
    platform: "linux-x64" as const,
  };
  const schema = `sha256:${"b".repeat(64)}`;
  const { stager, staged } = createFakeReleaseStager(
    input,
    schema,
    new Map([["runner", "runner"]]),
  );
  return {
    stager,
    input,
    schema,
    read: async (folder, file) => staged.get(folder)?.get(file) ?? null,
    entries: async () => [...staged.keys()],
  };
});
