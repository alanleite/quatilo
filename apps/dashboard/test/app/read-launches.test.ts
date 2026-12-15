import { expect, test } from "bun:test";
import { readExecutions, readLaunches } from "../../src/app/read-launches.ts";
import { createFakeDevDatabase } from "../../src/testing/dev-database.fake.ts";
import { launchSeed } from "../../src/testing/seed.ts";

test("masks secret-like text in executions and launches before they leave the server", async () => {
  const orchestrator = launchSeed.orchestrator;
  if (!orchestrator) throw new Error("seed changed");
  const [execution, ...executions] = orchestrator.executions;
  const [launch, ...launches] = orchestrator.launches;
  if (!execution || !launch) throw new Error("seed changed");
  const secret = "token=abcd1234efgh";
  const db = createFakeDevDatabase({
    ...launchSeed,
    orchestrator: {
      ...orchestrator,
      executions: [
        {
          ...execution,
          document: {
            ...(execution.document as object),
            ended: { kind: "partial-merge", reason: secret },
          },
        },
        ...executions,
      ],
      launches: [
        {
          ...launch,
          document: {
            ...(launch.document as object),
            view: { reason: secret, area: "checkout" },
          },
        },
        ...launches,
      ],
    },
  });
  expect(JSON.stringify(await readExecutions(db)())).not.toContain(
    "abcd1234efgh",
  );
  expect(JSON.stringify(await readLaunches(db)())).not.toContain(
    "abcd1234efgh",
  );
});

test("passes problems through", async () => {
  const db = createFakeDevDatabase(launchSeed, { unreachable: true });
  expect((await readExecutions(db)()).ok).toBe(false);
  expect((await readLaunches(db)()).ok).toBe(false);
});
