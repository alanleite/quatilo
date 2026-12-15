import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { createDiskDeployStore } from "../../src/adapters/deploy-store.ts";
import { createDeploy } from "../../src/app/invoke.ts";
import { deployStoreContract } from "../../src/testing/deploy-store.contract.ts";

const folders: string[] = [];
afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

deployStoreContract(
  async () => {
    const folder = await mkdtemp(join(tmpdir(), "quatilo-deploy-"));
    folders.push(folder);
    return createDiskDeployStore(folder);
  },
  async (store, request) =>
    createDeploy(store, { now: () => "2026-12-12T00:00:00Z" })(
      request as Parameters<ReturnType<typeof createDeploy>>[0],
    ),
);

test("reopens the recorded action across provider instances", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-deploy-"));
  folders.push(folder);
  const target = {
    service: "shop",
    environment: "prod",
    version: "v1",
    operationId: "one",
  };
  expect(await createDiskDeployStore(folder).apply("deploy", target)).toBe(
    "applied",
  );
  expect(await createDiskDeployStore(folder).apply("observe", target)).toBe(
    "applied",
  );
});

test("corrupt state and an existing lock fail closed", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-deploy-"));
  folders.push(folder);
  const target = {
    service: "shop",
    environment: "prod",
    version: "v1",
    operationId: "one",
  };
  await writeFile(join(folder, "state.json"), "{bad");
  await expect(
    createDiskDeployStore(folder).apply("deploy", target),
  ).rejects.toThrow();
  await mkdir(join(folder, "lock"));
  await expect(
    createDiskDeployStore(folder).apply("deploy", target),
  ).rejects.toThrow();
  const unavailable = join(folder, "not-a-directory");
  await writeFile(unavailable, "file");
  await expect(
    createDiskDeployStore(unavailable).apply("deploy", target),
  ).rejects.toThrow();
});

test("concurrent effects do not lose an applied action", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-deploy-"));
  folders.push(folder);
  const store = createDiskDeployStore(folder);
  const a = {
    service: "shop",
    environment: "prod",
    version: "v1",
    operationId: "one",
  };
  const b = { ...a, operationId: "two" };
  const results = await Promise.allSettled([
    store.apply("deploy", a),
    store.apply("deploy", b),
  ]);
  for (const [index, result] of results.entries()) {
    if (result.status === "fulfilled")
      expect(await store.apply("observe", index === 0 ? a : b)).toBe("applied");
  }
  expect(results.some((result) => result.status === "fulfilled")).toBe(true);
});

test("a failed write leaves the committed action intact", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-deploy-"));
  folders.push(folder);
  const store = createDiskDeployStore(folder);
  const first = {
    service: "shop",
    environment: "prod",
    version: "v1",
    operationId: "one",
  };
  const next = { ...first, version: "v2", operationId: "two" };
  expect(await store.apply("deploy", first)).toBe("applied");
  await mkdir(join(folder, "state.pending"));
  await expect(store.apply("deploy", next)).rejects.toThrow();
  await rm(join(folder, "state.pending"), { recursive: true });
  expect(await store.apply("observe", first)).toBe("applied");
  expect(await store.apply("observe", next)).toBe("unknown");
});
