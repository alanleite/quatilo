import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { flagsConformance } from "@quatilo/contracts/testing";
import { createMockService } from "../../src/adapters/mock-service";

const folders: string[] = [];
afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});
flagsConformance(async (now, inventory) => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-flags-mock-"));
  folders.push(folder);
  return createMockService(folder, now, inventory);
});

test("mock persists across instances and refuses a stuck lock or corrupt state", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-flags-mock-"));
  folders.push(folder);
  const now = () => "2026-12-12T00:00:00Z";
  const set = {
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
  await expect(createMockService("relative", now)(set)).rejects.toThrow();
  await createMockService(folder, now)(set);
  const observe = {
    ...set,
    operation: "observe",
    data: { flag: "x", environment: "stage", operationId: "one" },
  };
  expect((await createMockService(folder, now)(observe)).data).toMatchObject({
    state: "applied",
    percentage: 40,
  });
  await writeFile(join(folder, "service.next"), "incomplete");
  await mkdir(join(folder, "service-lock"));
  await expect(createMockService(folder, now)(set)).rejects.toThrow();
  await rmdir(join(folder, "service-lock"));
  expect((await createMockService(folder, now)(observe)).data).toMatchObject({
    state: "applied",
    percentage: 40,
  });
  await writeFile(join(folder, "service.json"), "invalid");
  await expect(createMockService(folder, now)(set)).rejects.toThrow();
});

test("concurrent mock requests cannot silently lose a successful change", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-flags-mock-"));
  folders.push(folder);
  const service = createMockService(folder, () => "2026-12-12T00:00:00Z");
  const set = (id: string) => ({
    capability: "flags",
    version: 1,
    operation: "set",
    data: { flag: id, environment: "stage", operationId: id, percentage: 30 },
  });
  const outcomes = await Promise.allSettled([
    service(set("a")),
    service(set("b")),
  ]);
  for (const [index, outcome] of outcomes.entries()) {
    if (outcome.status === "fulfilled") {
      const id = index === 0 ? "a" : "b";
      const result = await service({
        ...set(id),
        operation: "observe",
        data: { flag: id, environment: "stage", operationId: id },
      });
      expect(result.data).toMatchObject({ state: "applied", percentage: 30 });
    }
  }
  expect(outcomes.some((outcome) => outcome.status === "fulfilled")).toBe(true);
});

test("reads explicit inventory and targeted operations across restarts", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-flags-mock-"));
  folders.push(folder);
  const now = () => "2026-12-12T00:00:00Z";
  const target = {
    flag: "x",
    environment: "stage",
    operationId: "target",
    experiment: "test",
    variant: "on",
  };
  await writeFile(
    join(folder, "service.json"),
    JSON.stringify({
      operations: [
        {
          flag: "old",
          environment: "stage",
          operationId: "legacy",
          percentage: 30,
        },
      ],
    }),
  );
  await writeFile(
    join(folder, "inventory.json"),
    JSON.stringify([{ flag: "x", environment: "stage" }]),
  );
  const send = (operation: string, data: object) =>
    createMockService(
      folder,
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
  await writeFile(join(folder, "inventory.json"), "invalid");
  await expect(
    send("exists", { flag: "x", environment: "stage" }),
  ).rejects.toThrow();
});
