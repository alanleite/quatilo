import { beforeEach, expect, test } from "bun:test";
import {
  isFactWriteRefused,
  postgresFactStore,
  writeFacts,
} from "@quatilo/fact-log";
import { createLogFacts } from "../../src/adapters/log-facts.ts";
import { createPostgresContent } from "../../src/adapters/postgres-content.ts";
import { createPostgresOrchestratorStore } from "../../src/adapters/postgres-orchestrator-store.ts";
import { createQueueWorkRequests } from "../../src/adapters/queue-work-requests.ts";
import { uuidIds } from "../../src/adapters/uuid-ids.ts";
import { type FactRead, handleFact } from "../../src/app/handle-fact.ts";
import { createFakeClock } from "../../src/testing/clock.fake.ts";
import { createFakeCodeHost } from "../../src/testing/code-host.fake.ts";
import {
  apiYaml,
  approvedChange,
  implementYaml,
  listenerYaml,
  modelsYaml,
  opencodeJson,
  skills,
  webYaml,
} from "../../src/testing/fixtures.ts";
import { createFakeWorkspace } from "../../src/testing/workspace.fake.ts";
import { admin, pool, recreate, urlAs } from "./setup.ts";

const components = pool(urlAs("components"), 4);
const studio = pool(urlAs("studio"), 4);
const monitor = admin();
const factStore = postgresFactStore(studio);
beforeEach(recreate);

async function waitForLock(query = "lock_artifact_archive") {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const [row] = await monitor<{ blocked: boolean }[]>`
      select exists(select 1 from pg_stat_activity where datname = current_database()
        and wait_event_type = 'Lock' and query like ${`%${query}%`}) as blocked`;
    if (row?.blocked) return;
    await Bun.sleep(10);
  }
  throw new Error("archive read did not block");
}

async function setup() {
  const artifact = crypto.randomUUID();
  await studio`insert into quatilo.artifacts (id, created_by, created_at)
    values (${artifact}, 'ana', now())`;
  const events = approvedChange(artifact);
  await factStore.transaction(async (tx) => {
    const result = await writeFacts(factStore, tx, events);
    if (isFactWriteRefused(result)) throw new Error(JSON.stringify(result));
    return { commit: true, result: null };
  });
  const reports: string[] = [];
  const ports = {
    store: createPostgresOrchestratorStore(components),
    work: createQueueWorkRequests(components),
    facts: createLogFacts(components),
    content: createPostgresContent(components),
    workspace: createFakeWorkspace({
      listeners: { "implement-after-change.yaml": listenerYaml },
      executions: { "implement.yaml": implementYaml },
      services: { "api.yaml": apiYaml, "web.yaml": webYaml },
      skills: [...skills],
      models: modelsYaml,
      opencode: opencodeJson,
      env: "QUATILO_GITHUB_TOKEN=ghp_fake_token_never_shown\n",
    }),
    codeHost: createFakeCodeHost("ghp_fake_token_never_shown").host,
    clock: createFakeClock(),
    ids: uuidIds,
    report: (message: string) => reports.push(message),
  };
  return { artifact, events, ports, reports };
}

test("the real listener checks archive after waiting for the Studio row lock", async () => {
  const { artifact, events, ports, reports } = await setup();
  let release!: () => void;
  let locked!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const archive = studio.begin(async (tx) => {
    await tx`select id from quatilo.artifacts where id = ${artifact} for update`;
    locked();
    await held;
    await tx`update quatilo.artifacts set archived_at = now(), archived_by = 'ana'
      where id = ${artifact}`;
  });
  await ready;
  const admission = components.begin(async (tx) =>
    handleFact(ports, events.at(-1) as unknown as FactRead, tx),
  );
  try {
    await waitForLock();
  } finally {
    release();
  }
  await archive;
  await admission;
  expect(reports.join(" ")).toContain("archived");
  const work =
    await components`select id from quatilo.work_items where artifact = ${artifact}`;
  expect(work).toHaveLength(0);
});

test("a real listener holds its share lock through admission", async () => {
  const { artifact, events, ports } = await setup();
  let release!: () => void;
  let locked!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const store = {
    ...ports.store,
    isArtifactArchived: async (
      ...args: Parameters<typeof ports.store.isArtifactArchived>
    ) => {
      const result = await ports.store.isArtifactArchived(...args);
      locked();
      await held;
      return result;
    },
  };
  const admission = components.begin(async (tx) =>
    handleFact({ ...ports, store }, events.at(-1) as unknown as FactRead, tx),
  );
  await ready;
  const archive = studio.begin(async (tx) => {
    await tx`select id from quatilo.artifacts where id = ${artifact} for update`;
  });
  try {
    await waitForLock("quatilo.artifacts");
  } finally {
    release();
  }
  await admission;
  await archive;
  const facts = await factStore.transaction(async (tx) => ({
    commit: false,
    result: await factStore.ofArtifact(tx, artifact),
  }));
  expect(facts.some((fact) => fact.type === "execution-run.started")).toBe(
    true,
  );
  const work =
    await components`select id from quatilo.work_items where artifact = ${artifact}`;
  expect(work).toHaveLength(1);
});

for (const winner of ["restart", "archive"] as const) {
  test(`the real restart ${winner === "restart" ? "holds" : "waits for"} the archive lock`, async () => {
    const { artifact, events, ports, reports } = await setup();
    await components.begin((tx) =>
      handleFact(ports, events.at(-1) as unknown as FactRead, tx),
    );
    const facts = await factStore.transaction(async (tx) => ({
      commit: false,
      result: await factStore.ofArtifact(tx, artifact),
    }));
    const started = facts.find((fact) => fact.type === "execution-run.started");
    const executionRun = (
      started?.payload as { executionRun?: string } | undefined
    )?.executionRun;
    if (!executionRun) throw new Error("listener did not start an execution");
    await ports.store.transaction(async (tx) => {
      const source = await ports.store.loadRun(tx, executionRun, true);
      if (!source) throw new Error("execution missing");
      await ports.store.saveRun(tx, {
        ...source,
        state: "cancelled",
        waiting: null,
        ended: { kind: "failed", reason: "test", need: null },
        endedAt: "2026-12-10T12:00:00.000Z",
      });
      return { commit: true, result: null };
    });
    const request: FactRead = {
      id: crypto.randomUUID(),
      type: "execution-run.restart-requested",
      artifact,
      actor: { kind: "person", id: "ana" },
      payload: {
        executionRun,
        execution: "implement",
        mode: "from-scratch",
        roles: ["engineering"],
        note: null,
      },
    };
    let release!: () => void;
    let locked!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const store = {
      ...ports.store,
      isArtifactArchived: async (
        ...args: Parameters<typeof ports.store.isArtifactArchived>
      ) => {
        const value = await ports.store.isArtifactArchived(...args);
        if (winner === "restart") {
          locked();
          await held;
        }
        return value;
      },
    };
    const archive = () =>
      studio.begin(async (tx) => {
        await tx`select id from quatilo.artifacts where id = ${artifact} for update`;
        if (winner === "archive") {
          locked();
          await held;
        }
        if (winner === "archive")
          await tx`update quatilo.artifacts set archived_at = now(), archived_by = 'ana' where id = ${artifact}`;
      });
    const restart = () =>
      components.begin((tx) => handleFact({ ...ports, store }, request, tx));
    const first = winner === "restart" ? restart() : archive();
    await ready;
    const second = winner === "restart" ? archive() : restart();
    try {
      await waitForLock(
        winner === "restart" ? "quatilo.artifacts" : "lock_artifact_archive",
      );
    } finally {
      release();
    }
    await first;
    await second;
    const after = await factStore.transaction(async (tx) => ({
      commit: false,
      result: await factStore.ofArtifact(tx, artifact),
    }));
    expect(
      after.filter((fact) => fact.type === "execution-run.started"),
    ).toHaveLength(winner === "restart" ? 2 : 1);
    if (winner === "archive") expect(reports.join(" ")).toContain("archived");
  });
}
