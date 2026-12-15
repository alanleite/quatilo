// Cleanup at start against the real Docker and disk (spec 006, SC-003,
// CI-001): only the container and folder an earlier `serve` of this name
// left go; another Runner's, a `run-step`'s and an old unnamed one survive.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDiskRunFolders } from "../../src/adapters/disk-run-folders.ts";
import { createDockerContainers } from "../../src/adapters/docker-containers.ts";
import { systemClock } from "../../src/adapters/system-clock.ts";
import { cleanUp } from "../../src/app/clean-up.ts";
import type { RunnerOwner } from "../../src/domain/identity.ts";
import {
  testConfig,
  testOwner,
  testRunnerName,
  testSpec,
  uniqueRunId,
} from "../fixtures/requests.ts";
import {
  expectPreviewClosed,
  previewLoopback,
  previewReadiness,
  previewUrl,
  servePreview,
} from "./preview-http.ts";
import {
  fixtureWorkspace,
  integrationFile,
  realDockerCommand,
} from "./setup.ts";

const docker = createDockerContainers(realDockerCommand);
const started: string[] = [];

// Before the leak check of integrationFile, which would not see the old
// unnamed container, so a failing assertion never leaves one behind.
afterAll(async () => {
  for (const name of started) await docker.remove(name);
});

const file = integrationFile("clean-up", { credentials: false });

const name = `${testRunnerName}-cu`;
const earlier: RunnerOwner = testOwner("serve", "earlier", name);
const now: RunnerOwner = testOwner("serve", "now", name);
const otherName: RunnerOwner = testOwner(
  "serve",
  "other",
  `${testRunnerName}-other`,
);
const runStep: RunnerOwner = testOwner("run-step", "step", name);

const layout = { folders: ["output"], files: [] };
const none = async () => ({ kind: "missing" }) as const;

const cleanupTestTimeoutMs = 60_000;
test(
  "only the leftovers of an earlier serve of this name are removed; another name, run-step and an old container are untouched (SC-003, CI-001)",
  async () => {
    const deadline = previewReadiness(cleanupTestTimeoutMs);
    const root = file.folder();
    const runs = join(root, "runs");
    const secrets = join(root, "secrets");
    mkdirSync(runs, { recursive: true });
    mkdirSync(secrets, { recursive: true });
    const config = testConfig({ credentialsFolder: secrets, runsFolder: runs });

    const start = async (owner: RunnerOwner, old = false, preview = false) => {
      const runId = uniqueRunId("cu");
      const runFolder = join(root, `${runId}-mounts`);
      for (const dir of ["versions", "input", "output"])
        mkdirSync(join(runFolder, dir), { recursive: true });
      writeFileSync(join(runFolder, "input", "input.json"), "null");
      const spec = testSpec({
        runId,
        runFolder,
        workspace: fixtureWorkspace,
        config,
        owner,
      });
      const labelled = old
        ? { ...spec, labels: { "quatilo.runner": "1", "quatilo.run": runId } }
        : { ...spec, ...(preview ? { preview: previewLoopback } : {}) };
      started.push(spec.name);
      expect((await docker.start(labelled)).kind).toBe("started");
      return { name: spec.name, versions: join(runFolder, "versions") };
    };

    const folders = (owner: RunnerOwner) =>
      createDiskRunFolders({
        runsFolder: runs,
        runsAtOnce: 1,
        clock: systemClock,
        owner,
      });
    const reports: string[] = [];
    try {
      const { name: left, versions } = await start(earlier, false, true);
      const leftPreview = await previewUrl(left, 3000);
      expect(
        await servePreview(left, versions, leftPreview, deadline),
      ).toContain(leftPreview);
      const { name: other } = await start(otherName);
      const { name: step } = await start(runStep);
      const { name: old } = await start(earlier, true);

      await folders(earlier).create("left-1", layout, none);
      await folders(otherName).create("other-1", layout, none);
      await folders(runStep).create("step-1", layout, none);
      mkdirSync(join(runs, "bare-1"));

      const summary = await cleanUp({
        containers: docker,
        runFolders: folders(now),
        name,
        report: (m) => reports.push(m),
      });

      expect(summary).toEqual({
        containersRemoved: [left],
        foldersRemoved: ["left-1"],
        failures: 0,
      });
      expect(await docker.list(left)).toEqual([]);
      await expectPreviewClosed(leftPreview);
      for (const kept of [other, step, old])
        expect(await docker.list(kept)).toEqual([kept]);
      expect(readdirSync(runs).toSorted()).toEqual([
        "bare-1",
        "other-1",
        "step-1",
      ]);
      expect(reports).toEqual([
        `cleanup: removed the leftover container ${left}`,
        `cleanup: removed the leftover run folder ${join(runs, "left-1")}`,
      ]);
    } finally {
      for (const name of started) await docker.remove(name);
      for (const entry of readdirSync(root))
        rmSync(join(root, entry), { recursive: true, force: true });
    }
  },
  cleanupTestTimeoutMs,
);
