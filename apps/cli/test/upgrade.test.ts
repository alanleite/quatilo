import { expect, test } from "bun:test";
import { upgrade } from "../src/app/upgrade";
import { createFakeFiles } from "../src/testing/files.fake";
import { createFakeInstallation } from "../src/testing/installation.fake";
import { createFakeReleaseSource } from "../src/testing/release-source.fake";
import { createFakeReleaseStager } from "../src/testing/release-stager.fake";

function setup(options: Parameters<typeof createFakeInstallation>[1] = {}) {
  const previous = {
    path: "/versions/old",
    schema: `sha256:${"a".repeat(64)}`,
    commit: null,
    version: null,
    timestamp: "2026-12-01T12:00:00Z",
  };
  const input = {
    root: "/versions",
    index: new Uint8Array([1]),
    evidence: new Uint8Array([2]),
    archive: new Uint8Array([3]),
    repository: "example/quatilo",
    commit: "b".repeat(40),
    platform: "linux-x64" as const,
  };
  const release = {
    ...input,
    selection: { kind: "channel", channel: "stable" } as const,
  };
  const stage = createFakeReleaseStager(input, previous.schema, new Map());
  const source = createFakeReleaseSource(input);
  const installation = createFakeInstallation(previous, options);
  const disk = createFakeFiles(["/data"]);
  return {
    stage,
    source,
    installation,
    disk,
    input: {
      data: "/data",
      release,
      force: false,
      fenceToken: "c".repeat(64),
    },
    run: () =>
      upgrade(
        {
          files: disk.files,
          source,
          stager: stage.stager,
          installation: installation.installation,
        },
        {
          data: "/data",
          release,
          force: false,
          fenceToken: "c".repeat(64),
        },
      ),
  };
}

test("checks candidate before stopping and records a healthy switch", async () => {
  const h = setup();
  expect(await h.run()).toEqual({
    kind: "upgraded",
    commit: h.input.release.commit,
  });
  expect(h.installation.calls).toEqual([
    "current",
    "validate:/versions/stage-1",
    "runner:upgrade:drain",
    "stop",
    "select:/versions/stage-1",
    "start",
    "health",
  ]);
  expect((await h.disk.files.readJournal("/data")).kind).toBe("journal");
  const journal = await h.disk.files.readJournal("/data");
  if (journal.kind === "journal") {
    expect(journal.value.phase).toBe("healthy");
    expect(journal.value.previous).toEqual({
      path: "/versions/old",
      schema: `sha256:${"a".repeat(64)}`,
      commit: null,
    });
  }
});

test("invalid candidate and unsupported drain never switch a service", async () => {
  const invalid = setup({ problems: ["catalog.yaml: invalid"] });
  expect(await invalid.run()).toEqual({
    kind: "refused",
    reason: "catalog.yaml: invalid",
  });
  expect(invalid.installation.calls).toEqual([
    "current",
    "validate:/versions/stage-1",
  ]);
  const legacy = setup({ stopRunner: "unsupported" });
  expect((await legacy.run()).kind).toBe("blocked");
  expect(legacy.installation.calls).not.toContain("stop");
});

test("an unsupported drain can be retried with force instead of entering rollback", async () => {
  const h = setup({ runnerOutcomes: ["unsupported", "stopped"] });
  expect(await h.run()).toEqual({
    kind: "blocked",
    reason: "upgrade Runner unsupported",
  });
  expect((await h.disk.files.readJournal("/data")).kind).toBe("missing");
  expect(
    await upgrade(
      {
        files: h.disk.files,
        source: h.source,
        stager: h.stage.stager,
        installation: h.installation.installation,
      },
      { ...h.input, force: true },
    ),
  ).toEqual({ kind: "upgraded", commit: h.input.release.commit });
  expect(h.installation.calls).not.toContain("runner:rollback:force");
});

test("an unhealthy candidate is stopped, restored and never reported as success", async () => {
  const h = setup({ health: [false, true] });
  expect(await h.run()).toEqual({
    kind: "restored",
    reason: "candidate health failed",
  });
  expect(h.installation.selected()).toBe("/versions/old");
  expect(h.installation.calls).toContain("runner:rollback:drain");
  const journal = await h.disk.files.readJournal("/data");
  if (journal.kind !== "journal") throw new Error("journal missing");
  expect(journal.value.phase).toBe("restored");
});

test("failed recovery is reported and its journal is retained", async () => {
  const h = setup({ health: [false, false] });
  expect(await h.run()).toEqual({
    kind: "recovery-failed",
    reason: "candidate health failed",
  });
  const journal = await h.disk.files.readJournal("/data");
  if (journal.kind !== "journal") throw new Error("journal missing");
  expect(journal.value.phase).toBe("recovery-failed");
});

test("a failed migration restores the old version without activating the candidate", async () => {
  const h = setup({ migration: "migration-failed" });
  expect(await h.run()).toEqual({
    kind: "restored",
    reason: "database migration failed",
  });
  expect(h.installation.calls).not.toContain("select:/versions/stage-1");
  expect(h.installation.calls).toContain("select:/versions/old");
});

test("an unhealthy candidate cannot roll back across a committed migration", async () => {
  const h = setup({ databaseMatches: false, health: [false] });
  expect(await h.run()).toEqual({
    kind: "blocked",
    reason:
      "candidate health failed; database compatibility with the previous version cannot be confirmed; operator recovery required",
  });
  expect(h.installation.calls).not.toContain("select:/versions/old");
  expect(h.installation.calls.at(-1)).toBe("stop");
});

test("a service stop failure attempts recovery and reports if it cannot stop safely", async () => {
  const h = setup({ fail: "stopServices" });
  expect(await h.run()).toEqual({
    kind: "recovery-failed",
    reason: "services did not stop",
  });
  expect(h.installation.calls).toContain("runner:rollback:drain");
  expect(h.installation.calls).not.toContain("select:/versions/stage-1");
});

test("rollback timeout leaves the candidate fenced without cancelling work", async () => {
  const h = setup({ health: [false], runnerOutcomes: ["stopped", "timeout"] });
  expect(await h.run()).toEqual({
    kind: "blocked",
    reason: "rollback Runner timeout: candidate health failed",
  });
  expect(h.installation.calls).not.toContain("select:/versions/old");
  const journal = await h.disk.files.readJournal("/data");
  if (journal.kind !== "journal") throw new Error("journal missing");
  expect(journal.value.phase).toBe("restoring");
});

test("a Runner error during rollback reports failed recovery", async () => {
  const h = setup({ health: [false], runnerOutcomes: ["stopped", "failed"] });
  expect(await h.run()).toEqual({
    kind: "recovery-failed",
    reason: "candidate health failed",
  });
  const journal = await h.disk.files.readJournal("/data");
  if (journal.kind !== "journal") throw new Error("journal missing");
  expect(journal.value.phase).toBe("recovery-failed");
});

test("a health check exception still restores the previous version", async () => {
  const h = setup();
  let checks = 0;
  const installation = {
    ...h.installation.installation,
    async healthy() {
      if (checks++ === 0) throw new Error("health probe failed");
      return true;
    },
  };
  expect(
    await upgrade(
      {
        files: h.disk.files,
        source: h.source,
        stager: h.stage.stager,
        installation,
      },
      h.input,
    ),
  ).toEqual({ kind: "restored", reason: "candidate health failed" });
  expect(h.installation.selected()).toBe("/versions/old");
});

test("an interrupted switch is restored before any new release is staged", async () => {
  const h = setup();
  await h.disk.files.writeJournal("/data", {
    version: 1,
    previous: {
      path: "/versions/old",
      schema: `sha256:${"a".repeat(64)}`,
      commit: null,
    },
    candidate: {
      path: "/versions/interrupted",
      schema: `sha256:${"a".repeat(64)}`,
      commit: "d".repeat(40),
    },
    fenceToken: "e".repeat(64),
    forceUpgrade: false,
    forceRollback: false,
    phase: "switched",
  });
  let fetched = false;
  expect(
    await upgrade(
      {
        files: h.disk.files,
        source: {
          async latest() {
            fetched = true;
            throw new Error("offline");
          },
        },
        stager: h.stage.stager,
        installation: h.installation.installation,
      },
      h.input,
    ),
  ).toEqual({
    kind: "restored",
    reason: "interrupted upgrade recovered",
  });
  expect(fetched).toBe(false);
  expect(h.stage.staged.size).toBe(0);
  expect(h.installation.calls).toEqual([
    "runner:rollback:drain",
    "stop",
    "select:/versions/old",
    "start",
    "health",
  ]);
});

test("interrupted database preparation never restarts either package automatically", async () => {
  const h = setup();
  await h.disk.files.writeJournal("/data", {
    version: 1,
    previous: {
      path: "/versions/old",
      schema: `sha256:${"a".repeat(64)}`,
      commit: null,
    },
    candidate: {
      path: "/versions/interrupted",
      schema: `sha256:${"a".repeat(64)}`,
      commit: "d".repeat(40),
    },
    fenceToken: "e".repeat(64),
    forceUpgrade: false,
    forceRollback: false,
    phase: "migrating",
  });
  expect(await h.run()).toEqual({
    kind: "blocked",
    reason:
      "database preparation was interrupted; operator recovery required before starting services",
  });
  expect(h.installation.calls).toEqual([]);
  expect(h.stage.staged.size).toBe(0);
});

test("force never bypasses candidate validation", async () => {
  const h = setup({ problems: ["runner.json: invalid"] });
  expect(
    await upgrade(
      {
        files: h.disk.files,
        source: h.source,
        stager: h.stage.stager,
        installation: h.installation.installation,
      },
      { ...h.input, force: true },
    ),
  ).toEqual({ kind: "refused", reason: "runner.json: invalid" });
  expect(h.installation.calls).not.toContain("runner:upgrade:force");
});

test("unverified bytes cannot stop the installation", async () => {
  const h = setup();
  expect(
    await upgrade(
      {
        files: h.disk.files,
        source: createFakeReleaseSource({
          ...h.input.release,
          evidence: new Uint8Array(),
        }),
        stager: h.stage.stager,
        installation: h.installation.installation,
      },
      h.input,
    ),
  ).toEqual({ kind: "refused", reason: "invalid release" });
  expect(h.installation.calls).toEqual(["current"]);
});

test("a changed schema is prepared after stop and can be activated", async () => {
  const mismatch = setup();
  const stager = createFakeReleaseStager(
    mismatch.input.release,
    `sha256:${"f".repeat(64)}`,
    new Map(),
  );
  expect(
    await upgrade(
      {
        files: mismatch.disk.files,
        source: mismatch.source,
        stager: stager.stager,
        installation: mismatch.installation.installation,
      },
      mismatch.input,
    ),
  ).toEqual({ kind: "upgraded", commit: mismatch.input.release.commit });
  expect(mismatch.installation.calls).toContain("stop");
});

test("a source cannot substitute another repository", async () => {
  const h = setup();
  const source = createFakeReleaseSource({
    ...h.input.release,
    repository: "other/quatilo",
  });
  expect(
    await upgrade(
      {
        files: h.disk.files,
        source: {
          latest: () =>
            source.latest({ ...h.input.release, repository: "other/quatilo" }),
        },
        stager: h.stage.stager,
        installation: h.installation.installation,
      },
      h.input,
    ),
  ).toEqual({ kind: "refused", reason: "release source identity differs" });
  expect(h.stage.staged.size).toBe(0);
  expect(h.installation.calls).toEqual(["current"]);
});

test("matching commits cannot hide a changed installed schema", async () => {
  const h = setup();
  const installation = {
    ...h.installation.installation,
    current: async () => ({
      path: "/versions/old",
      schema: `sha256:${"f".repeat(64)}`,
      commit: h.input.release.commit,
      version: null,
      timestamp: "2026-12-15T12:00:00Z",
    }),
  };
  expect(
    await upgrade(
      {
        files: h.disk.files,
        source: h.source,
        stager: h.stage.stager,
        installation,
      },
      h.input,
    ),
  ).toEqual({
    kind: "refused",
    reason: "schema fingerprint differs for the installed commit",
  });
});

test("a concurrent upgrade refuses before staging or stopping", async () => {
  const h = setup();
  const lock = await h.disk.files.lockUpgrade("/data");
  if (lock.kind !== "locked") throw new Error("lock unavailable");
  try {
    expect(await h.run()).toEqual({
      kind: "blocked",
      reason: "installation lock is busy",
    });
    expect(h.installation.calls).toEqual([]);
    expect(h.stage.staged.size).toBe(0);
  } finally {
    await lock.release();
  }
});

test("force is explicit for upgrade and health-failure rollback", async () => {
  const h = setup({ health: [false, true] });
  expect(
    await upgrade(
      {
        files: h.disk.files,
        source: h.source,
        stager: h.stage.stager,
        installation: h.installation.installation,
      },
      { ...h.input, force: true },
    ),
  ).toEqual({ kind: "restored", reason: "candidate health failed" });
  expect(h.installation.calls).toContain("runner:upgrade:force");
  expect(h.installation.calls).toContain("runner:rollback:force");
  const journal = await h.disk.files.readJournal("/data");
  if (journal.kind !== "journal") throw new Error("journal missing");
  expect(journal.value.forceUpgrade).toBe(true);
  expect(journal.value.forceRollback).toBe(true);
});

test("a completed recovery is cleared only after its restored version is healthy", async () => {
  const h = setup({ health: [true, true] });
  await h.disk.files.writeJournal("/data", {
    version: 1,
    previous: {
      path: "/versions/old",
      schema: `sha256:${"a".repeat(64)}`,
      commit: null,
    },
    candidate: {
      path: "/versions/interrupted",
      schema: `sha256:${"a".repeat(64)}`,
      commit: "d".repeat(40),
    },
    fenceToken: "e".repeat(64),
    forceUpgrade: false,
    forceRollback: false,
    phase: "restored",
  });
  expect(await h.run()).toEqual({
    kind: "upgraded",
    commit: h.input.release.commit,
  });
});

test("a completed journal is retained if restored health is unknown", async () => {
  const h = setup({ health: [false] });
  await h.disk.files.writeJournal("/data", {
    version: 1,
    previous: {
      path: "/versions/old",
      schema: `sha256:${"a".repeat(64)}`,
      commit: null,
    },
    candidate: {
      path: "/versions/interrupted",
      schema: `sha256:${"a".repeat(64)}`,
      commit: "d".repeat(40),
    },
    fenceToken: "e".repeat(64),
    forceUpgrade: false,
    forceRollback: false,
    phase: "restored",
  });
  expect(await h.run()).toEqual({
    kind: "blocked",
    reason: "completed upgrade state cannot be verified",
  });
  expect(h.stage.staged.size).toBe(0);
  expect((await h.disk.files.readJournal("/data")).kind).toBe("journal");
});

function installedAt(
  h: ReturnType<typeof setup>,
  installed: Readonly<{
    version: string | null;
    commit: string;
    timestamp: string;
  }>,
) {
  return {
    ...h.installation.installation,
    current: async () => {
      h.installation.calls.push("current");
      return {
        path: "/versions/old",
        schema: `sha256:${"a".repeat(64)}`,
        ...installed,
      };
    },
  };
}

test("following a channel never installs an older release", async () => {
  const h = setup();
  const installation = installedAt(h, {
    version: "v0.2.0",
    commit: "d".repeat(40),
    timestamp: "2026-12-01T12:00:00Z",
  });
  const source = createFakeReleaseSource(h.input.release, {
    version: "v0.1.0",
    commit: h.input.release.commit,
    timestamp: "2026-12-15T12:00:00Z",
  });
  const ports = {
    files: h.disk.files,
    source,
    stager: h.stage.stager,
    installation,
  };
  expect(await upgrade(ports, h.input)).toEqual({
    kind: "no-newer",
    newest: "v0.1.0",
  });
  expect(h.stage.staged.size).toBe(0);
  expect(h.installation.calls).toEqual(["current"]);
  expect(
    await upgrade(ports, {
      ...h.input,
      release: {
        ...h.input.release,
        selection: { kind: "tag", tag: "v0.1.0" },
      },
      explicit: true,
    }),
  ).toEqual({
    kind: "refused",
    reason:
      "v0.1.0 is not newer than the installed v0.2.0; downgrades are refused",
  });
  expect(h.stage.staged.size).toBe(0);
  expect((await h.disk.files.readJournal("/data")).kind).toBe("missing");
});

test("a test build older than the installed commit is refused when named", async () => {
  const h = setup();
  const installation = installedAt(h, {
    version: null,
    commit: "d".repeat(40),
    timestamp: "2026-12-20T12:00:00Z",
  });
  expect(
    await upgrade(
      {
        files: h.disk.files,
        source: h.source,
        stager: h.stage.stager,
        installation,
      },
      { ...h.input, explicit: true },
    ),
  ).toEqual({
    kind: "refused",
    reason: `release-${h.input.release.commit} is not newer than the installed release-${"d".repeat(40)}; downgrades are refused`,
  });
});

test("the stable version of the installed test build's commit is already current", async () => {
  const h = setup();
  const installation = installedAt(h, {
    version: null,
    commit: h.input.release.commit,
    timestamp: "2026-12-15T12:00:00Z",
  });
  const source = createFakeReleaseSource(h.input.release, {
    version: "v0.1.0",
    commit: h.input.release.commit,
    timestamp: "2026-12-15T12:00:00Z",
  });
  const ports = {
    files: h.disk.files,
    source,
    stager: h.stage.stager,
    installation,
  };
  expect(await upgrade(ports, h.input)).toEqual({ kind: "already-current" });
  expect(
    await upgrade(ports, {
      ...h.input,
      release: {
        ...h.input.release,
        selection: { kind: "tag", tag: "v0.1.0" },
      },
      explicit: true,
    }),
  ).toEqual({ kind: "already-current" });
  expect(h.installation.calls).not.toContain("stop");
});

test("an installed test build without a version upgrades to a newer stable version", async () => {
  const h = setup();
  const installation = installedAt(h, {
    version: null,
    commit: "d".repeat(40),
    timestamp: "2026-12-01T12:00:00Z",
  });
  const source = createFakeReleaseSource(h.input.release, {
    version: "v0.1.0",
    commit: h.input.release.commit,
    timestamp: "2026-12-15T12:00:00Z",
  });
  expect(
    await upgrade(
      { files: h.disk.files, source, stager: h.stage.stager, installation },
      h.input,
    ),
  ).toEqual({ kind: "upgraded", commit: h.input.release.commit });
});

test("a source whose identity names another commit is refused before staging", async () => {
  const h = setup();
  const source = createFakeReleaseSource(h.input.release, {
    version: null,
    commit: "e".repeat(40),
    timestamp: "2026-12-15T12:00:00Z",
  });
  expect(
    await upgrade(
      {
        files: h.disk.files,
        source,
        stager: h.stage.stager,
        installation: h.installation.installation,
      },
      h.input,
    ),
  ).toEqual({ kind: "refused", reason: "release commit differs" });
  expect(h.stage.staged.size).toBe(0);
});
