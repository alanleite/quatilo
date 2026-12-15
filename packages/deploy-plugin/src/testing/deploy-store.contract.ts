import { expect, test } from "bun:test";
import { pluginConformance } from "@quatilo/contracts/testing";
import type { CapabilityRequest } from "@quatilo/contracts";
import type { DeployStore } from "../ports.ts";

export function deployStoreContract(
  create: () => Promise<DeployStore>,
  invoke: (store: DeployStore, request: CapabilityRequest) => Promise<unknown>,
) {
  const first = {
    service: "checkout",
    environment: "stage",
    version: "v1",
    operationId: "deploy-1",
  };
  pluginConformance(
    { capability: "deploy", version: 1, operation: "deploy", data: first },
    async (request) => invoke(await create(), request),
  );
  test("deploys, observes and rolls back an explicit target", async () => {
    const store = await create();
    expect(await store.apply("deploy", first)).toBe("applied");
    expect(await store.apply("observe", first)).toBe("applied");
    const rollback = { ...first, version: "v0", operationId: "rollback-1" };
    expect(await store.apply("rollback", rollback)).toBe("applied");
    expect(await store.apply("observe", rollback)).toBe("applied");
    expect(await store.apply("observe", { ...first, service: "other" })).toBe(
      "unknown",
    );
  });
  test("deduplicates identical actions and refuses conflicting identity", async () => {
    const store = await create();
    expect(await store.apply("deploy", first)).toBe("applied");
    expect(await store.apply("deploy", first)).toBe("applied");
    expect(await store.apply("rollback", first)).toBe("conflict");
    expect(await store.apply("deploy", { ...first, version: "v2" })).toBe(
      "conflict",
    );
    expect(await store.apply("observe", first)).toBe("applied");
    expect(
      await store.apply("observe", { ...first, operationId: "missing" }),
    ).toBe("unknown");
  });
  test("reconciles an action after its response is lost", async () => {
    const store = await create();
    await store.apply("deploy", first);
    expect(await store.apply("observe", first)).toBe("applied");
    expect(
      await store.apply("observe", { ...first, environment: "elsewhere" }),
    ).toBe("unknown");
  });
}
