import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import {
  createDeploy,
  createDiskDeployStore,
  createMockDeployService,
} from "@quatilo/deploy-plugin";
import { deployStoreContract } from "@quatilo/deploy-plugin/testing";
import { createMockService } from "../../src/adapters/mock-service.ts";

const folders: string[] = [];
async function folder() {
  const value = await mkdtemp(join(tmpdir(), "quatilo-mock-deploy-"));
  folders.push(value);
  return value;
}
afterAll(async () => {
  await Promise.all(
    folders.map((value) => rm(value, { recursive: true, force: true })),
  );
});

deployStoreContract(
  async () => createMockDeployService(createMockService(await folder())),
  async (store, request) =>
    createDeploy(store, { now: () => "2026-12-12T00:00:00Z" })(
      request as Parameters<ReturnType<typeof createDeploy>>[0],
    ),
);

test("mock service has independent persistent state and fails closed", async () => {
  const path = await folder();
  const target = {
    service: "shop",
    environment: "prod",
    version: "v1",
    operationId: "one",
  };
  expect(await createMockService(path)("deploy", target)).toBe("applied");
  expect(await createMockService(path)("observe", target)).toBe("applied");
  expect(
    JSON.parse(await readFile(join(path, "mock-service.json"), "utf8")),
  ).toBeObject();
  await writeFile(join(path, "mock-service.json"), "{bad");
  await expect(createMockService(path)("observe", target)).rejects.toThrow();
});

test("mock service does not share the disk provider's state", async () => {
  const path = await folder();
  const target = {
    service: "shop",
    environment: "prod",
    version: "v1",
    operationId: "one",
  };
  expect(await createDiskDeployStore(path).apply("deploy", target)).toBe(
    "applied",
  );
  expect(await createMockService(path)("observe", target)).toBe("unknown");
  expect(await createMockService(path)("deploy", target)).toBe("applied");
  await writeFile(join(path, "state.json"), "{bad");
  expect(await createMockService(path)("observe", target)).toBe("applied");
});

test("mock service rejects lock contention without losing an action", async () => {
  const path = await folder();
  const a = {
    service: "shop",
    environment: "prod",
    version: "v1",
    operationId: "one",
  };
  const b = { ...a, operationId: "two" };
  const service = createMockService(path);
  const results = await Promise.allSettled([
    service("deploy", a),
    service("deploy", b),
  ]);
  for (const [index, result] of results.entries())
    if (result.status === "fulfilled")
      expect(await service("observe", index === 0 ? a : b)).toBe("applied");
  expect(results.some((result) => result.status === "fulfilled")).toBe(true);
});

test("an existing mock service lock refuses without applying an action", async () => {
  const path = await folder();
  const target = {
    service: "shop",
    environment: "prod",
    version: "v1",
    operationId: "one",
  };
  const service = createMockService(path);
  await mkdir(join(path, "mock-service.lock"));
  await expect(service("deploy", target)).rejects.toThrow();
  await expect(readFile(join(path, "mock-service.json"))).rejects.toThrow();
  await rmdir(join(path, "mock-service.lock"));
  expect(await service("observe", target)).toBe("unknown");
});

test("mock service preserves committed actions when a write fails", async () => {
  const path = await folder();
  const first = {
    service: "shop",
    environment: "prod",
    version: "v1",
    operationId: "one",
  };
  const next = { ...first, version: "v2", operationId: "two" };
  const service = createMockService(path);
  expect(await service("deploy", first)).toBe("applied");
  await mkdir(join(path, "mock-service.pending"));
  await expect(service("deploy", next)).rejects.toThrow();
  await rmdir(join(path, "mock-service.pending"));
  expect(await service("observe", first)).toBe("applied");
  expect(await service("observe", next)).toBe("unknown");
});

test("malformed replies and service failures do not become success", async () => {
  const target = {
    service: "shop",
    environment: "prod",
    version: "v1",
    operationId: "one",
  };
  const invalid = createMockDeployService(async () => "unexpected");
  const failed = createMockDeployService(async () => {
    throw new Error("service failed");
  });
  await expect(invalid.apply("deploy", target)).rejects.toThrow();
  await expect(failed.apply("deploy", target)).rejects.toThrow();
});
