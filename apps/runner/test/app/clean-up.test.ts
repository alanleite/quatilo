// Cleanup at start with fakes (spec 006, FR-010 to FR-013, CI-001): only
// what an earlier `serve` of this name left goes, and no failure stops it.
import { expect, test } from "bun:test";
import { cleanUp } from "../../src/app/clean-up.ts";
import type { RunnerOwner } from "../../src/domain/identity.ts";
import { createFakeContainers } from "../../src/testing/containers.fake.ts";
import {
  createFakeRunFolders,
  fakeOwner,
} from "../../src/testing/run-folders.fake.ts";
import { pinnedImage, testSpec } from "../fixtures/requests.ts";

const layout = { folders: ["output"], files: [] };
const none = async () => ({ kind: "missing" }) as const;

function machine() {
  const docker = createFakeContainers();
  docker.addImage(pinnedImage);
  const disk = createFakeRunFolders({ owner: fakeOwner });
  const reports: string[] = [];
  const start = async (runId: string, owner: RunnerOwner) =>
    docker.containers.start(
      testSpec({ runId, runFolder: "/runs/x", workspace: "/ws", owner }),
    );
  return {
    docker,
    disk,
    reports,
    start,
    report: (m: string) => reports.push(m),
  };
}

const earlier: RunnerOwner = { ...fakeOwner, instance: "earlier" };
const otherName: RunnerOwner = { ...fakeOwner, name: "beta" };
const runStep: RunnerOwner = { ...fakeOwner, command: "run-step" };

test("removes only the containers and folders an earlier serve of this name left (CI-001)", async () => {
  const m = machine();
  await m.start("left", earlier);
  await m.start("beta", otherName);
  await m.start("step", runStep);
  await m.disk.another(earlier).create("left-1", layout, none);
  await m.disk.another(otherName).create("beta-1", layout, none);
  await m.disk.another(runStep).create("step-1", layout, none);
  m.disk.bare("bare-1");

  const summary = await cleanUp({
    containers: m.docker.containers,
    runFolders: m.disk.folders,
    name: fakeOwner.name,
    report: m.report,
  });

  expect(summary).toEqual({
    containersRemoved: ["quatilo-run-left-1"],
    foldersRemoved: ["left-1"],
    failures: 0,
  });
  for (const name of ["quatilo-run-beta-1", "quatilo-run-step-1"])
    expect(await m.docker.containers.list(name)).toEqual([name]);
  expect([...m.disk.names()].toSorted()).toEqual([
    "bare-1",
    "beta-1",
    "step-1",
  ]);
  expect(m.reports).toEqual([
    "cleanup: removed the leftover container quatilo-run-left-1",
    "cleanup: removed the leftover run folder /runs/left-1",
  ]);
});

test("a container that cannot be removed is reported, its folder is kept, and the rest goes on", async () => {
  const m = machine();
  await m.start("a", earlier);
  await m.start("b", earlier);
  await m.disk.another(earlier).create("a-1", layout, none);
  await m.disk.another(earlier).create("b-1", layout, none);
  m.docker.failRemove("quatilo-run-a-1");
  const summary = await cleanUp({
    containers: m.docker.containers,
    runFolders: m.disk.folders,
    name: fakeOwner.name,
    report: m.report,
  });
  expect(summary).toEqual({
    containersRemoved: ["quatilo-run-b-1"],
    foldersRemoved: ["b-1"],
    failures: 2,
  });
  expect(m.disk.names()).toEqual(["a-1"]);
  expect(m.reports).toEqual([
    "cleanup: the leftover container quatilo-run-a-1 could not be removed",
    "cleanup: removed the leftover container quatilo-run-b-1",
    "cleanup: the leftover run folder /runs/a-1 is kept, since its container may still run",
    "cleanup: removed the leftover run folder /runs/b-1",
  ]);
});

test("a container whose absence cannot be proven is reported as a failure", async () => {
  const m = machine();
  await m.start("a", earlier);
  const summary = await cleanUp({
    containers: { ...m.docker.containers, list: async () => "failed" },
    runFolders: m.disk.folders,
    name: fakeOwner.name,
    report: m.report,
  });
  expect(summary.failures).toBe(1);
  expect(summary.containersRemoved).toEqual([]);
  expect(m.reports).toEqual([
    "cleanup: the leftover container quatilo-run-a-1 could not be proven gone",
  ]);
});

test("Docker down: the containers are reported unlisted, and the folders are kept, since their containers may still run", async () => {
  const m = machine();
  await m.disk.another(earlier).create("a-1", layout, none);
  m.docker.dockerDown();
  const summary = await cleanUp({
    containers: m.docker.containers,
    runFolders: m.disk.folders,
    name: fakeOwner.name,
    report: m.report,
  });
  expect(summary).toEqual({
    containersRemoved: [],
    foldersRemoved: [],
    failures: 2,
  });
  expect(m.reports).toEqual([
    "cleanup: the leftover containers could not be listed",
    "cleanup: the leftover run folder /runs/a-1 is kept, since its container may still run",
  ]);
  expect(m.disk.names()).toEqual(["a-1"]);
});

test("folders that cannot be listed or removed are reported, never thrown", async () => {
  const m = machine();
  await m.start("a", earlier);
  m.disk.fail("leftovers");
  const listedFail = await cleanUp({
    containers: m.docker.containers,
    runFolders: m.disk.folders,
    name: fakeOwner.name,
    report: m.report,
  });
  expect(listedFail).toEqual({
    containersRemoved: ["quatilo-run-a-1"],
    foldersRemoved: [],
    failures: 1,
  });
  expect(m.reports).toContain(
    "cleanup: the leftover run folders could not be listed",
  );

  const n = machine();
  await n.disk.another(earlier).create("b-1", layout, none);
  n.disk.fail("remove");
  const removeFail = await cleanUp({
    containers: n.docker.containers,
    runFolders: n.disk.folders,
    name: fakeOwner.name,
    report: n.report,
  });
  expect(removeFail.failures).toBe(1);
  expect(n.reports).toEqual([
    "cleanup: the leftover run folder /runs/b-1 could not be removed",
  ]);
  expect(n.disk.names()).toEqual(["b-1"]);
});
