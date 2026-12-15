import { expect, test } from "bun:test";
import { createDeploy } from "../src/app/invoke.ts";
import { deployStoreContract } from "../src/testing/deploy-store.contract.ts";
import { createFakeDeployStore } from "../src/testing/deploy-store.fake.ts";

deployStoreContract(
  async () => createFakeDeployStore(),
  async (store, request) =>
    createDeploy(store, { now: () => "2026-12-12T00:00:00Z" })(
      request as Parameters<ReturnType<typeof createDeploy>>[0],
    ),
);

test("a lost response is reconciled without a second action", async () => {
  const store = createFakeDeployStore();
  const call = createDeploy(store, { now: () => "2026-12-12T00:00:00Z" });
  const target = {
    service: "shop",
    environment: "stage",
    version: "v1",
    operationId: "one",
  };
  await call({
    capability: "deploy",
    version: 1,
    operation: "deploy",
    data: target,
  });
  const observed = await call({
    capability: "deploy",
    version: 1,
    operation: "observe",
    data: target,
  });
  expect(observed.data).toMatchObject({ ...target, state: "applied" });
});
