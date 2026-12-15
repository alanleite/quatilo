import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { flagsConformance } from "@quatilo/contracts/testing";
import { createDiskFlags } from "../../src/adapters/flags-disk";

const folders: string[] = [];
afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});
async function folder() {
  const path = await mkdtemp(join(tmpdir(), "quatilo-flags-"));
  folders.push(path);
  return path;
}
flagsConformance(async (now, inventory) =>
  createDiskFlags(await folder(), now, inventory),
);

test("restarts, contention and invalid state fail closed", async () => {
  const path = await folder();
  const now = () => "2026-12-12T00:00:00Z";
  const request = {
    capability: "flags",
    version: 1,
    operation: "set",
    data: {
      flag: "x",
      environment: "stage",
      operationId: "one",
      percentage: 40,
    },
  };
  await expect(createDiskFlags("relative", now)(request)).rejects.toThrow();
  await createDiskFlags(path, now)(request);
  const observed = await createDiskFlags(
    path,
    now,
  )({
    ...request,
    operation: "observe",
    data: { flag: "x", environment: "stage", operationId: "one" },
  });
  expect(observed.data).toMatchObject({ state: "applied", percentage: 40 });
  await writeFile(join(path, "state.next"), "incomplete");
  await mkdir(join(path, "lock"));
  await expect(createDiskFlags(path, now)(request)).rejects.toThrow();
  await rmdir(join(path, "lock"));
  expect(
    (
      await createDiskFlags(
        path,
        now,
      )({
        ...request,
        operation: "observe",
        data: { flag: "x", environment: "stage", operationId: "one" },
      })
    ).data,
  ).toMatchObject({ state: "applied", percentage: 40 });
  await writeFile(join(path, "state.json"), "invalid");
  await expect(createDiskFlags(path, now)(request)).rejects.toThrow();
});

test("concurrent writes are serialized or refused without losing a success", async () => {
  const path = await folder();
  const provider = createDiskFlags(path, () => "2026-12-12T00:00:00Z");
  const make = (operationId: string) => ({
    capability: "flags",
    version: 1,
    operation: "set",
    data: {
      flag: operationId,
      environment: "stage",
      operationId,
      percentage: 20,
    },
  });
  const outcomes = await Promise.allSettled([
    provider(make("a")),
    provider(make("b")),
  ]);
  for (const [index, outcome] of outcomes.entries()) {
    if (outcome.status === "fulfilled") {
      const name = index === 0 ? "a" : "b";
      const observation = await provider({
        ...make(name),
        operation: "observe",
        data: { flag: name, environment: "stage", operationId: name },
      });
      expect(observation.data).toMatchObject({
        state: "applied",
        percentage: 20,
      });
    }
  }
  expect(outcomes.some((outcome) => outcome.status === "fulfilled")).toBe(true);
});

test("reads explicit inventory and targeted operations across restarts", async () => {
  const path = await folder();
  const now = () => "2026-12-12T00:00:00Z";
  const target = {
    flag: "x",
    environment: "stage",
    operationId: "target",
    experiment: "test",
    variant: "on",
  };
  await writeFile(
    join(path, "state.json"),
    JSON.stringify([
      {
        flag: "old",
        environment: "stage",
        operationId: "legacy",
        percentage: 30,
      },
    ]),
  );
  await writeFile(
    join(path, "inventory.json"),
    JSON.stringify([{ flag: "x", environment: "stage" }]),
  );
  const send = (operation: string, data: object) =>
    createDiskFlags(
      path,
      now,
    )({ capability: "flags", version: 1, operation, data });
  expect(
    (await send("exists", { flag: "x", environment: "stage" })).data,
  ).toMatchObject({ existence: "present" });
  expect((await send("setTarget", target)).data).toMatchObject({
    ...target,
    state: "applied",
  });
  expect(
    (
      await send("observeTarget", {
        flag: "x",
        environment: "stage",
        operationId: "target",
      })
    ).data,
  ).toMatchObject({ ...target, state: "applied" });
  expect(
    (
      await send("observe", {
        flag: "old",
        environment: "stage",
        operationId: "legacy",
      })
    ).data,
  ).toMatchObject({ percentage: 30, state: "applied" });
  await writeFile(join(path, "inventory.json"), "invalid");
  await expect(
    send("exists", { flag: "x", environment: "stage" }),
  ).rejects.toThrow();
});
