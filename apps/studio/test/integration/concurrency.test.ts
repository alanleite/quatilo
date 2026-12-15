// Artifact row locking serializes work, archiving and concurrent mutations.
import { beforeEach, expect, test } from "bun:test";
import {
  createReader,
  isFactWriteRefused,
  postgresFactStore,
  systemClock,
  writeFacts,
} from "@quatilo/fact-log";
import { claimWork, finishWork, postgresWorkStore } from "@quatilo/work-queue";
import { createLogFacts } from "../../src/adapters/log-facts.ts";
import { createPostgresArtifactEvents } from "../../src/adapters/postgres-artifact-events.ts";
import { createPostgresContent } from "../../src/adapters/postgres-content.ts";
import { createPostgresStudioStore } from "../../src/adapters/postgres-studio-store.ts";
import { createQueueWorkRequests } from "../../src/adapters/queue-work-requests.ts";
import { uuidIds } from "../../src/adapters/uuid-ids.ts";
import type { StudioPorts } from "../../src/app/context.ts";
import { handleFact } from "../../src/app/handle-fact.ts";
import {
  reactTo,
  rename,
  restartExecutionRun,
  retry,
  saveOwnInput,
  comment,
  setArchived,
  startFlow,
} from "../../src/app/operations.ts";
import { projectFact } from "../../src/app/project-fact.ts";
import { isRefusal } from "../../src/domain/errors.ts";
import { createFakeAuthentication } from "../../src/testing/authentication.fake.ts";
import { createFakeClock } from "../../src/testing/clock.fake.ts";
import {
  catalogYaml,
  modelsYaml,
  opencodeJson,
  optionsYaml,
  reviewYaml,
} from "../../src/testing/fixtures.ts";
import { createFakeRoles } from "../../src/testing/roles.fake.ts";
import { createFakeWorkspace } from "../../src/testing/workspace.fake.ts";
import { admin, pool, recreate, urlAs } from "./setup.ts";

const a = pool(urlAs("studio"), 4);
const b = pool(urlAs("studio"), 4);
const components = pool(urlAs("components"), 4);
const monitor = admin();
const factStore = postgresFactStore(components);
const seedFact = async (type: string, values: Record<string, unknown> = {}) =>
  factStore.transaction(async (tx) => {
    const cause = String(values.causedBy ?? crypto.randomUUID());
    const execution =
      (values.payload as { executionRun?: string } | undefined)?.executionRun ??
      crypto.randomUUID();
    const payload =
      type === "run.attempt-ended"
        ? {
            runId: cause,
            attempt: 1,
            ending: "result",
            result: null,
            item: "given-up",
            attempts: null,
          }
        : type === "run.pull-request-ready"
          ? {
              runId: cause,
              attempt: 1,
              service: "api",
              number: 12,
              url: "https://example.com",
              opened: true,
            }
          : type === "execution-run.started"
            ? {
                executionRun: execution,
                execution: { id: "implement", name: "Implement", version: 1 },
                branch: "quatilo/test",
                cause: { kind: "listener", listener: "test" },
              }
            : type === "execution-run.stopped"
              ? {
                  executionRun: execution,
                  kind: "merge-unknown",
                  reason: "test",
                  merged: [],
                }
              : {
                  executionRun: execution,
                  kind: "failed",
                  reason: "test",
                  need: null,
                };
    const result = await writeFacts(factStore, tx, [
      {
        id: crypto.randomUUID(),
        type,
        version: 1,
        time: new Date().toISOString(),
        producer: type.startsWith("run.") ? "runner" : "orchestrator",
        actor: {
          kind: "component",
          id: type.startsWith("run.") ? "runner/test" : "orchestrator",
        },
        flowRun: crypto.randomUUID(),
        ...values,
        payload,
      },
    ]);
    if (isFactWriteRefused(result)) throw new Error(JSON.stringify(result));
    return { commit: true, result: result[0]?.order ?? 0 };
  });
const advance = async (reader: string, order: number) =>
  factStore.transaction(async (tx) => {
    await factStore.lockPosition(tx, reader);
    await factStore.movePosition(tx, reader, order);
    return { commit: true, result: null };
  });

async function waitForLock(query: string) {
  const until = Date.now() + 5_000;
  while (Date.now() < until) {
    const [row] = await monitor<{ blocked: boolean }[]>`
      select exists (
        select 1 from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock'
          and query like ${`%${query}%`}
      ) as blocked`;
    if (row?.blocked) return;
    await Bun.sleep(10);
  }
  throw new Error(`no blocked query for ${query}`);
}

const portsOn = (
  sql: typeof a,
  editable = false,
  form = false,
): StudioPorts<never> =>
  ({
    store: createPostgresStudioStore(sql),
    work: createQueueWorkRequests(sql),
    facts: createLogFacts(sql),
    content: createPostgresContent(sql),
    artifactEvents: createPostgresArtifactEvents(sql),
    workspace: createFakeWorkspace({
      catalog: { parsed: catalogYaml },
      options: { parsed: optionsYaml },
      models: { parsed: modelsYaml },
      opencode: { parsed: opencodeJson },
      flows: ["review", "second", "third"].map((id) => ({
        file: `${id}.yaml`,
        content: {
          parsed: {
            ...reviewYaml,
            id,
            steps: reviewYaml.steps.map((step) => ({
              ...step,
              ...(form ? { skills: {}, rule: undefined } : {}),
              fields: step.fields.map((field) => ({
                ...field,
                readOnly: !editable,
              })),
            })),
          },
        },
      })),
      teams: [],
      executions: [
        {
          file: "implement.yaml",
          content: {
            parsed: {
              version: 1,
              id: "implement",
              name: "Implement",
              restart: { roles: ["product"] },
              steps: [],
            },
          },
        },
      ],
    }).workspace,
    auth: createFakeAuthentication(),
    roles: createFakeRoles({ ana: ["product"], bea: ["engineering"] }).roles,
    clock: createFakeClock().clock,
    ids: uuidIds,
  }) as unknown as StudioPorts<never>;

beforeEach(recreate);

for (const winner of ["restart", "archive"] as const) {
  test(`${winner} holds the row while a restart request competes with archive`, async () => {
    const artifact = crypto.randomUUID();
    const executionRun = crypto.randomUUID();
    await a`insert into quatilo.artifacts (id, created_by, created_at)
      values (${artifact}, 'ana', now())`;
    const ports = portsOn(a);
    const run = {
      executionRun,
      execution: { id: "implement", name: "Implement", version: 1 },
    };
    await ports.store.transaction(async (tx) => {
      await ports.artifactEvents.save(tx, {
        position: "100",
        type: "execution-run.started",
        artifact,
        ...run,
      });
      await ports.artifactEvents.save(tx, {
        position: "101",
        type: "execution-run.cancelled",
        artifact,
        executionRun,
        kind: "failed",
        merged: [],
        need: null,
      });
      return { commit: true, result: null };
    });
    let release!: () => void;
    let acquired!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    const gated = {
      ...ports,
      store: {
        ...ports.store,
        loadArtifact: async (
          ...args: Parameters<typeof ports.store.loadArtifact>
        ) => {
          const value = await ports.store.loadArtifact(...args);
          acquired();
          await held;
          return value;
        },
      },
    };
    const input = {
      person: "ana",
      artifact,
      executionRun,
      mode: "from-scratch" as const,
      note: null,
    };
    const first =
      winner === "restart"
        ? restartExecutionRun(gated, input)
        : setArchived(gated, artifact, "ana", true);
    await ready;
    const second =
      winner === "restart"
        ? setArchived(portsOn(b), artifact, "ana", true)
        : restartExecutionRun(portsOn(b), input);
    try {
      await waitForLock("quatilo.artifacts");
    } finally {
      release();
    }
    expect(isRefusal(await first)).toBe(false);
    expect(await second).toMatchObject({
      code: winner === "restart" ? "artifact-busy" : "artifact-archived",
    });
    const facts = await factStore.transaction(async (tx) => ({
      commit: false,
      result: await factStore.ofArtifact(tx, artifact),
    }));
    expect(facts.map((fact) => fact.type)).toEqual(
      winner === "restart"
        ? ["execution-run.restart-requested"]
        : ["artifact.archived"],
    );
    if (winner === "archive") {
      expect(
        isRefusal(await setArchived(portsOn(a), artifact, "ana", false)),
      ).toBe(false);
      expect(isRefusal(await restartExecutionRun(portsOn(a), input))).toBe(
        false,
      );
    }
  });
}

for (const winner of ["retry", "archive"] as const) {
  test(`${winner} holds the row while a retry competes with archive`, async () => {
    const started = await startFlow(
      portsOn(a, true, true),
      "ana",
      "review",
      null,
    );
    if (isRefusal(started)) throw new Error(started.message);
    await a`update quatilo.steps set state = 'failed'
      where flow_run = ${started.flowRun} and step_index = 0`;
    let release!: () => void;
    let acquired!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    const original = portsOn(a, true, true);
    const gated = {
      ...original,
      store: {
        ...original.store,
        loadArtifact: async (
          ...args: Parameters<typeof original.store.loadArtifact>
        ) => {
          const value = await original.store.loadArtifact(...args);
          acquired();
          await held;
          return value;
        },
      },
    };
    const at = { person: "ana", flowRun: started.flowRun, step: "spec" };
    const first =
      winner === "retry"
        ? retry(gated, at)
        : setArchived(gated, started.artifact, "ana", true);
    await ready;
    const second =
      winner === "retry"
        ? setArchived(portsOn(b, true, true), started.artifact, "ana", true)
        : retry(portsOn(b, true, true), at);
    try {
      await waitForLock("quatilo.artifacts");
    } finally {
      release();
    }
    expect(isRefusal(await first)).toBe(false);
    const result = await second;
    if (winner === "archive")
      expect(result).toMatchObject({ code: "artifact-archived" });
    else expect(isRefusal(result)).toBe(false);
    const [row] = await a<{ state: string; archived: boolean }[]>`
      select s.state, a.archived_at is not null as archived from quatilo.steps s
      join quatilo.artifacts a on a.id = ${started.artifact}
      where s.flow_run = ${started.flowRun} and s.step_index = 0`;
    expect(row).toEqual({
      state: winner === "retry" ? "open" : "failed",
      archived: true,
    });
    const [work] = await a<{ n: number }[]>`
      select count(*)::int as n from quatilo.work_items where artifact = ${started.artifact}`;
    expect(work?.n).toBe(0);
    const facts = await factStore.transaction(async (tx) => ({
      commit: false,
      result: await factStore.ofArtifact(tx, started.artifact),
    }));
    expect(
      facts.filter((fact) => fact.type === "artifact.archived"),
    ).toHaveLength(1);
    if (winner === "archive") {
      expect(
        isRefusal(
          await setArchived(portsOn(a), started.artifact, "ana", false),
        ),
      ).toBe(false);
      expect(isRefusal(await retry(portsOn(a, true, true), at))).toBe(false);
    }
  });
}

for (const winner of ["start", "archive"] as const) {
  test(`${winner} holds the row while flow start competes with archive`, async () => {
    const artifact = crypto.randomUUID();
    await a`insert into quatilo.artifacts (id, created_by, created_at)
      values (${artifact}, 'ana', now())`;
    let release!: () => void;
    let acquired!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    const original = portsOn(a);
    const gated = {
      ...original,
      store: {
        ...original.store,
        loadArtifact: async (
          ...args: Parameters<typeof original.store.loadArtifact>
        ) => {
          const value = await original.store.loadArtifact(...args);
          acquired();
          await held;
          return value;
        },
      },
    };
    const first =
      winner === "start"
        ? startFlow(gated, "ana", "review", artifact)
        : setArchived(gated, artifact, "ana", true);
    await ready;
    const second =
      winner === "start"
        ? setArchived(portsOn(b), artifact, "ana", true)
        : startFlow(portsOn(b), "ana", "review", artifact);
    try {
      await waitForLock("quatilo.artifacts");
    } finally {
      release();
    }
    expect(isRefusal(await first)).toBe(false);
    const result = await second;
    if (winner === "archive")
      expect(result).toMatchObject({ code: "artifact-archived" });
    else expect(isRefusal(result)).toBe(false);
    const [row] = await a<{ archived: boolean; work: number }[]>`
      select archived_at is not null as archived,
        (select count(*)::int from quatilo.work_items where artifact = ${artifact}) as work
      from quatilo.artifacts where id = ${artifact}`;
    expect(row).toEqual({ archived: true, work: 0 });
    if (winner === "archive") {
      expect(
        isRefusal(await setArchived(portsOn(a), artifact, "ana", false)),
      ).toBe(false);
      expect(
        isRefusal(await startFlow(portsOn(a), "ana", "review", artifact)),
      ).toBe(false);
    }
  });
}

for (const action of ["input", "comment", "approval"] as const) {
  for (const winner of ["action", "archive"] as const) {
    test(`${winner} holds the row while ${action} competes with archive`, async () => {
      const started = await startFlow(
        portsOn(a, true, true),
        "ana",
        "review",
        null,
      );
      if (isRefusal(started)) throw new Error(started.message);
      const at = {
        person: "ana",
        flowRun: started.flowRun,
        step: "spec",
        version: 1,
      };
      const act = (ports: StudioPorts<never>) =>
        action === "input"
          ? saveOwnInput(ports, { ...at, field: "notes", value: "changed" })
          : action === "comment"
            ? comment(ports, { ...at, field: "notes", text: "changed" })
            : reactTo(ports, { ...at, kind: "approve" });
      let release!: () => void;
      let acquired!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const ready = new Promise<void>((resolve) => {
        acquired = resolve;
      });
      const original = portsOn(a, true, true);
      const gated = {
        ...original,
        store: {
          ...original.store,
          loadArtifact: async (
            ...args: Parameters<typeof original.store.loadArtifact>
          ) => {
            const value = await original.store.loadArtifact(...args);
            acquired();
            await held;
            return value;
          },
        },
      };
      const first =
        winner === "action"
          ? act(gated)
          : setArchived(gated, started.artifact, "ana", true);
      await ready;
      const second =
        winner === "action"
          ? setArchived(portsOn(b, true, true), started.artifact, "ana", true)
          : act(portsOn(b, true, true));
      try {
        await waitForLock("quatilo.artifacts");
      } finally {
        release();
      }
      expect(isRefusal(await first)).toBe(false);
      const result = await second;
      if (winner === "archive")
        expect(result).toMatchObject({ code: "artifact-archived" });
      else if (action === "approval")
        expect(result).toMatchObject({ code: "artifact-busy" });
      else expect(isRefusal(result)).toBe(false);
      const [row] = await a<{ archived: boolean }[]>`
        select archived_at is not null as archived from quatilo.artifacts where id = ${started.artifact}`;
      expect(row?.archived).toBe(winner === "archive" || action !== "approval");
      if (winner === "archive") {
        expect(
          isRefusal(
            await setArchived(portsOn(a), started.artifact, "ana", false),
          ),
        ).toBe(false);
        expect(isRefusal(await act(portsOn(a, true, true)))).toBe(false);
      }
    });
  }
}

for (const winner of ["rename", "archive"] as const) {
  test(`${winner} owns the artifact lock before the other operation`, async () => {
    const artifact = crypto.randomUUID();
    await a`insert into quatilo.artifacts (id, created_by, created_at)
      values (${artifact}, 'ana', now())`;
    let release!: () => void;
    let acquired!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    const original = portsOn(a);
    const gated = {
      ...original,
      store: {
        ...original.store,
        loadArtifact: async (
          ...args: Parameters<typeof original.store.loadArtifact>
        ) => {
          const result = await original.store.loadArtifact(...args);
          acquired();
          await held;
          return result;
        },
      },
    };
    const first =
      winner === "rename"
        ? rename(gated, artifact, "Before archive", "ana")
        : setArchived(gated, artifact, "ana", true);
    await ready;
    const second =
      winner === "rename"
        ? setArchived(portsOn(b), artifact, "ana", true)
        : rename(portsOn(b), artifact, "Too late", "ana");
    try {
      await waitForLock("quatilo.artifacts");
    } finally {
      release();
    }
    expect(isRefusal(await first)).toBe(false);
    const result = await second;
    if (winner === "archive")
      expect(result).toMatchObject({ code: "artifact-archived" });
    else expect(isRefusal(result)).toBe(false);
    const [row] = await a<{ title: string | null; archived: boolean }[]>`
      select title, archived_at is not null as archived from quatilo.artifacts where id = ${artifact}`;
    expect(row).toEqual({
      title: winner === "rename" ? "Before archive" : null,
      archived: true,
    });
    const facts = await factStore.transaction(async (tx) => ({
      commit: false,
      result: await factStore.ofArtifact(tx, artifact),
    }));
    expect(facts.map((fact) => fact.type)).toEqual(
      winner === "rename"
        ? ["artifact.title-changed", "artifact.archived"]
        : ["artifact.archived"],
    );
    if (winner === "archive") {
      expect(
        isRefusal(await setArchived(portsOn(a), artifact, "ana", false)),
      ).toBe(false);
      expect(
        isRefusal(await rename(portsOn(a), artifact, "After restore", "ana")),
      ).toBe(false);
    }
  });
}

test("an informational fact committed late projects without changing the archive", async () => {
  const started = await startFlow(
    portsOn(a, true, true),
    "ana",
    "review",
    null,
  );
  if (isRefusal(started)) throw new Error(started.message);
  const other = await startFlow(portsOn(a, true, true), "ana", "review", null);
  if (isRefusal(other)) throw new Error(other.message);
  const work = crypto.randomUUID();
  await a`insert into quatilo.work_items
    (id, type, version, time, producer, actor_kind, actor_id, artifact, payload)
    values (${work}, 'session.run', 1, now(), 'studio', 'component', 'studio',
      ${started.artifact}, '{}'::jsonb)`;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const payload = {
    runId: work,
    attempt: 1,
    service: "api",
    number: 12,
    url: "https://example.com",
    opened: true,
  };
  const committed = held.then(() =>
    seedFact("run.pull-request-ready", {
      flowRun: started.flowRun,
      causedBy: work,
      payload,
    }),
  );
  try {
    await a`update quatilo.work_items set state = 'completed' where id = ${work}`;
    expect(
      isRefusal(await setArchived(portsOn(a), started.artifact, "ana", true)),
    ).toBe(false);
    await factStore.startAtEnd("studio-artifact-events");
  } finally {
    release();
  }
  expect(await committed).toBeGreaterThan(0);
  await seedFact("run.pull-request-ready", {
    flowRun: other.flowRun,
    causedBy: work,
    payload,
  });
  const store = createPostgresStudioStore(a);
  const events = createPostgresArtifactEvents(a);
  let seen!: () => void;
  const next = new Promise<void>((resolve) => {
    seen = resolve;
  });
  const reader = createReader(postgresFactStore(a), systemClock, {
    name: "studio-artifact-events",
    handle: async (event, tx) => {
      await projectFact(
        events,
        event as unknown as Record<string, unknown>,
        tx,
        store,
      );
      if (event.flowRun === other.flowRun) seen();
    },
  });
  const running = reader.run();
  try {
    await Promise.race([
      next,
      Bun.sleep(5000).then(() => {
        throw new Error("reader did not reach the other artifact");
      }),
    ]);
  } finally {
    await reader.stop();
  }
  expect(await running).toBeUndefined();
  expect(await events.after(started.artifact, "0")).toMatchObject([
    { type: "run.pull-request-ready" },
  ]);
  expect(await events.after(other.artifact, "0")).toMatchObject([
    { type: "run.pull-request-ready" },
  ]);
});

test("a late Runner activity is projected on an archived artifact", async () => {
  const started = await startFlow(
    portsOn(a, true, true),
    "ana",
    "review",
    null,
  );
  if (isRefusal(started)) throw new Error(started.message);
  expect(
    isRefusal(await setArchived(portsOn(a), started.artifact, "ana", true)),
  ).toBe(false);
  const store = createPostgresStudioStore(a);
  const events = createPostgresArtifactEvents(a);
  await store.transaction(async (tx) => {
    await projectFact(
      events,
      {
        type: "run.pull-request-ready",
        flowRun: started.flowRun,
        order: 999,
        time: "2026-12-09T10:00:00Z",
        payload: {
          runId: "work",
          service: "api",
          number: 12,
          url: "https://example.com",
          opened: true,
        },
      },
      tx,
      store,
    );
    return { commit: true, result: null };
  });
  expect(await events.after(started.artifact, "0")).toMatchObject([
    { type: "run.pull-request-ready" },
  ]);
});

test("an unconsumed completed Runner result blocks archive", async () => {
  const artifact = crypto.randomUUID();
  const work = crypto.randomUUID();
  await a`insert into quatilo.artifacts (id, created_by, created_at)
    values (${artifact}, 'ana', now())`;
  await a`insert into quatilo.work_items
    (id, type, version, time, producer, actor_kind, actor_id, artifact, payload, state)
    values (${work}, 'session.run', 1, now(), 'studio', 'component', 'studio',
      ${artifact}, '{}'::jsonb, 'completed')`;
  const order = await seedFact("run.attempt-ended", { causedBy: work });
  expect(await setArchived(portsOn(a), artifact, "ana", true)).toMatchObject({
    code: "artifact-busy",
  });
  await advance("studio", order);
  expect(isRefusal(await setArchived(portsOn(a), artifact, "ana", true))).toBe(
    false,
  );
});

test("queue claim and finish keep an artifact busy until its result is consumed", async () => {
  const artifact = crypto.randomUUID();
  const work = crypto.randomUUID();
  await a`insert into quatilo.artifacts (id, created_by, created_at)
    values (${artifact}, 'ana', now())`;
  await a`insert into quatilo.work_items
    (id, type, version, time, producer, actor_kind, actor_id, artifact, payload)
    values (${work}, 'session.run', 1, now(), 'studio', 'component', 'studio',
      ${artifact}, '{}'::jsonb)`;
  const queue = postgresWorkStore(components);
  let releaseClaim!: () => void;
  let claimReady!: () => void;
  const claimHeld = new Promise<void>((resolve) => {
    releaseClaim = resolve;
  });
  const claimLocked = new Promise<void>((resolve) => {
    claimReady = resolve;
  });
  const claiming = components.begin(async (tx) => {
    const result = await claimWork(queue, tx, {
      types: ["session.run"],
      leaseMs: 60_000,
      attemptLimit: 1,
      claimer: "test",
    });
    claimReady();
    await claimHeld;
    return result;
  });
  await claimLocked;
  try {
    expect(await setArchived(portsOn(a), artifact, "ana", true)).toMatchObject({
      code: "artifact-busy",
    });
  } finally {
    releaseClaim();
  }
  const claimed = await claiming;
  expect(claimed.claimed).not.toBeNull();
  expect(await setArchived(portsOn(a), artifact, "ana", true)).toMatchObject({
    code: "artifact-busy",
  });
  let releaseFinish!: () => void;
  let finishReady!: () => void;
  const finishHeld = new Promise<void>((resolve) => {
    releaseFinish = resolve;
  });
  const finishLocked = new Promise<void>((resolve) => {
    finishReady = resolve;
  });
  const finishing = components.begin(async (tx) => {
    const result = await finishWork(queue, tx, {
      id: work,
      attempt: 1,
      outcome: "succeeded",
      diagnostic: null,
      retry: false,
      attemptLimit: 1,
    });
    expect(result).toMatchObject({ kind: "finished", item: "completed" });
    const appended = await writeFacts(factStore, tx, [
      {
        id: crypto.randomUUID(),
        type: "run.attempt-ended",
        version: 1,
        time: new Date().toISOString(),
        producer: "runner",
        actor: { kind: "component", id: "runner/test" },
        flowRun: crypto.randomUUID(),
        causedBy: work,
        payload: {
          runId: work,
          attempt: 1,
          ending: "result",
          result: null,
          item: "completed",
          attempts: null,
        },
      },
    ]);
    if (isFactWriteRefused(appended)) throw new Error("fact refused");
    finishReady();
    await finishHeld;
    return appended[0]?.order ?? 0;
  });
  await finishLocked;
  try {
    expect(await setArchived(portsOn(a), artifact, "ana", true)).toMatchObject({
      code: "artifact-busy",
    });
  } finally {
    releaseFinish();
  }
  const order = await finishing;
  expect(await setArchived(portsOn(a), artifact, "ana", true)).toMatchObject({
    code: "artifact-busy",
  });
  await advance("studio", order);
  expect(isRefusal(await setArchived(portsOn(a), artifact, "ana", true))).toBe(
    false,
  );
});

test("a real result reader holds archive until it applies the pending result", async () => {
  const started = await startFlow(portsOn(a, true), "ana", "review", null);
  if (isRefusal(started)) throw new Error(started.message);
  const at = {
    flowRun: started.flowRun,
    step: "spec",
    version: 1,
    kind: "request-revision" as const,
  };
  await reactTo(portsOn(a, true), { ...at, person: "ana" });
  await reactTo(portsOn(a, true), { ...at, person: "bea" });
  const [item] = await a<{ id: string }[]>`
    select id::text from quatilo.work_items where artifact = ${started.artifact}`;
  if (!item) throw new Error("revision work missing");
  await a`update quatilo.work_items set state = 'given-up' where id = ${item.id}`;
  const event = {
    id: crypto.randomUUID(),
    type: "run.attempt-ended",
    version: 1,
    time: new Date().toISOString(),
    producer: "runner",
    actor: { kind: "component", id: "runner/test" },
    flowRun: started.flowRun,
    causedBy: item.id,
    payload: {
      runId: item.id,
      attempt: 1,
      ending: "result",
      result: null,
      item: "given-up",
      attempts: [{ attempt: 1, ending: "failed", diagnostic: "timeout" }],
    },
  };
  const order = await factStore.transaction(async (tx) => {
    const written = await writeFacts(factStore, tx, [event]);
    if (isFactWriteRefused(written)) throw new Error("fact refused");
    return { commit: true, result: written[0]?.order ?? 0 };
  });
  expect(
    await setArchived(portsOn(a, true), started.artifact, "ana", true),
  ).toMatchObject({ code: "artifact-busy" });
  let release!: () => void;
  let locked!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const ports = portsOn(a, true);
  const gated = {
    ...ports,
    store: {
      ...ports.store,
      loadArtifact: async (
        ...args: Parameters<typeof ports.store.loadArtifact>
      ) => {
        const value = await ports.store.loadArtifact(...args);
        locked();
        await held;
        return value;
      },
    },
  };
  const reader = postgresFactStore(a);
  const processing = reader.transaction(async (tx) => {
    await reader.lockPosition(tx, "studio");
    await handleFact(gated, event, tx as never);
    await reader.movePosition(tx, "studio", order);
    return { commit: true, result: null };
  });
  await ready;
  const archive = setArchived(portsOn(b, true), started.artifact, "ana", true);
  try {
    await waitForLock("quatilo.artifacts");
  } finally {
    release();
  }
  await processing;
  expect(isRefusal(await archive)).toBe(false);
  const [row] = await a<{ state: string; archived: boolean }[]>`
    select s.state, a.archived_at is not null as archived from quatilo.steps s
    join quatilo.artifacts a on a.id = ${started.artifact}
    where s.flow_run = ${started.flowRun} and s.step_index = 0`;
  expect(row).toEqual({ state: "failed", archived: true });
});

test("unexpected Runner start and result on an archive retain the reader position", async () => {
  const started = await startFlow(portsOn(a, true), "ana", "review", null);
  if (isRefusal(started)) throw new Error(started.message);
  const at = {
    flowRun: started.flowRun,
    step: "spec",
    version: 1,
    kind: "request-revision" as const,
  };
  await reactTo(portsOn(a, true), { ...at, person: "ana" });
  await reactTo(portsOn(a, true), { ...at, person: "bea" });
  const [item] = await a<{ id: string }[]>`
    select id::text from quatilo.work_items where artifact = ${started.artifact}`;
  if (!item) throw new Error("revision work missing");
  await a`update quatilo.artifacts set archived_at = now(), archived_by = 'ana'
    where id = ${started.artifact}`;
  const reader = postgresFactStore(a);
  const before = await portsOn(a, true).store.transaction(async (tx) => ({
    commit: false,
    result: await portsOn(a, true).store.loadArtifact(
      tx,
      started.artifact,
      false,
    ),
  }));
  const events = [
    {
      type: "run.validated",
      causedBy: item.id,
      actor: { kind: "component", id: "runner/test" },
      payload: { attempt: 1 },
    },
    {
      type: "run.attempt-ended",
      causedBy: item.id,
      payload: {
        item: "given-up",
        result: null,
        attempts: [{ attempt: 1, ending: "failed", diagnostic: "timeout" }],
      },
    },
  ];
  for (const event of events) {
    await expect(
      reader.transaction(async (tx) => {
        await reader.lockPosition(tx, "studio");
        await handleFact(portsOn(a, true), event, tx as never);
        await reader.movePosition(tx, "studio", 999);
        return { commit: true, result: null };
      }),
    ).rejects.toThrow("archived artifact");
    const position = await reader.transaction(async (tx) => ({
      commit: false,
      result: await reader.lockPosition(tx, "studio"),
    }));
    expect(position).toBe(0);
  }
  const after = await portsOn(a, true).store.transaction(async (tx) => ({
    commit: false,
    result: await portsOn(a, true).store.loadArtifact(
      tx,
      started.artifact,
      false,
    ),
  }));
  expect(after).toEqual(before);
  const [work] = await a<
    { state: string }[]
  >`select state from quatilo.work_items where id = ${item.id}`;
  expect(work?.state).toBe("waiting");
});

test("a stopped execution holds the artifact until it is cancelled", async () => {
  const artifact = crypto.randomUUID();
  const executionRun = crypto.randomUUID();
  await a`insert into quatilo.artifacts (id, created_by, created_at)
    values (${artifact}, 'ana', now())`;
  await seedFact("execution-run.started", {
    artifact,
    payload: { executionRun },
  });
  await seedFact("execution-run.stopped", {
    artifact,
    payload: { executionRun },
  });
  expect(await setArchived(portsOn(a), artifact, "ana", true)).toMatchObject({
    code: "artifact-busy",
  });
  await seedFact("execution-run.cancelled", {
    artifact,
    payload: { executionRun },
  });
  expect(isRefusal(await setArchived(portsOn(a), artifact, "ana", true))).toBe(
    false,
  );
});

test("an unconsumed Runner activity blocks archive until projected", async () => {
  const artifact = crypto.randomUUID();
  const work = crypto.randomUUID();
  await a`insert into quatilo.artifacts (id, created_by, created_at)
    values (${artifact}, 'ana', now())`;
  await a`insert into quatilo.work_items
    (id, type, version, time, producer, actor_kind, actor_id, artifact, payload, state)
    values (${work}, 'session.run', 1, now(), 'studio', 'component', 'studio',
      ${artifact}, '{}'::jsonb, 'completed')`;
  const order = await seedFact("run.pull-request-ready", { causedBy: work });
  expect(await setArchived(portsOn(a), artifact, "ana", true)).toMatchObject({
    code: "artifact-busy",
  });
  await advance("studio-artifact-events", order);
  expect(isRefusal(await setArchived(portsOn(a), artifact, "ana", true))).toBe(
    false,
  );
});

test("an execution admitted under a share lock blocks a concurrent archive", async () => {
  const artifact = crypto.randomUUID();
  const execution = crypto.randomUUID();
  await a`insert into quatilo.artifacts (id, created_by, created_at)
    values (${artifact}, 'ana', now())`;
  let release!: () => void;
  let locked!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const admit = components.begin(async (tx) => {
    const [row] = await tx`
      select archived_at from quatilo.lock_artifact_archive(${artifact}::uuid)`;
    expect(row?.archived_at).toBeNull();
    locked();
    await held;
    const result = await writeFacts(factStore, tx, [
      {
        id: crypto.randomUUID(),
        type: "execution-run.started",
        version: 1,
        time: new Date().toISOString(),
        producer: "orchestrator",
        actor: { kind: "component", id: "orchestrator" },
        artifact,
        flowRun: crypto.randomUUID(),
        payload: {
          executionRun: execution,
          execution: { id: "implement", name: "Implement", version: 1 },
          branch: "quatilo/test",
          cause: { kind: "listener", listener: "test" },
        },
      },
    ]);
    if (isFactWriteRefused(result)) throw new Error(JSON.stringify(result));
  });
  await ready;
  const archive = setArchived(portsOn(a), artifact, "ana", true);
  try {
    await waitForLock("quatilo.artifacts");
  } finally {
    release();
  }
  await admit;
  expect(await archive).toMatchObject({ code: "artifact-busy" });
});

test("an execution checking behind an archive sees the committed archive", async () => {
  const artifact = crypto.randomUUID();
  await a`insert into quatilo.artifacts (id, created_by, created_at)
    values (${artifact}, 'ana', now())`;
  let release!: () => void;
  let locked!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const ready = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const archive = a.begin(async (tx) => {
    await tx`select id from quatilo.artifacts where id = ${artifact} for update`;
    locked();
    await held;
    await tx`update quatilo.artifacts set archived_at = now(), archived_by = 'ana'
      where id = ${artifact}`;
  });
  await ready;
  const check = components.begin(async (tx) => {
    const [row] = await tx`
      select archived_at from quatilo.lock_artifact_archive(${artifact}::uuid)`;
    return row?.archived_at;
  });
  try {
    await waitForLock("lock_artifact_archive");
  } finally {
    release();
  }
  await archive;
  expect(await check).not.toBeNull();
});

test("competing default-rule form approvals finish exactly once", async () => {
  const started = await startFlow(
    portsOn(a, true, true),
    "ana",
    "review",
    null,
  );
  if (isRefusal(started)) throw new Error(started.message);
  const at = {
    flowRun: started.flowRun,
    step: "spec",
    version: 1,
    kind: "approve" as const,
  };
  const [x, y] = await Promise.all([
    reactTo(portsOn(a, true, true), { ...at, person: "ana" }),
    reactTo(portsOn(b, true, true), { ...at, person: "bea" }),
  ]);
  expect(
    [x, y].map((r) => (isRefusal(r) ? r.code : r.state)).toSorted(),
  ).toEqual(["finished", "step-finished"]);
  const store = postgresFactStore(a);
  const facts = await store.transaction(async (tx) => ({
    commit: false,
    result: await store.ofFlowRun(tx, started.flowRun),
  }));
  expect(facts.filter((fact) => fact.type === "step.finished")).toHaveLength(1);
});

test("two flow runs started at once on one artifact: one starts, the other is refused", async () => {
  const first = await startFlow(portsOn(a), "ana", "review", null);
  if (isRefusal(first)) throw new Error(first.message);
  const at = {
    flowRun: first.flowRun,
    step: "spec",
    version: 1,
    kind: "approve" as const,
  };
  await reactTo(portsOn(a), { ...at, person: "ana" });
  expect(await reactTo(portsOn(a), { ...at, person: "bea" })).toMatchObject({
    state: "finished",
  });
  const [x, y] = await Promise.all([
    startFlow(portsOn(a), "ana", "second", first.artifact),
    startFlow(portsOn(b), "bea", "third", first.artifact),
  ]);
  expect(
    [x, y].map((r) => (isRefusal(r) ? r.code : "started")).toSorted(),
  ).toEqual(["flow-run-going", "started"]);
});

test("archiving while a flow run starts on the artifact: exactly one wins (specs/037-artifact-archive)", async () => {
  for (let round = 0; round < 5; round += 1) {
    const first = await startFlow(portsOn(a), "ana", "review", null);
    if (isRefusal(first)) throw new Error(first.message);
    const at = {
      flowRun: first.flowRun,
      step: "spec",
      version: 1,
      kind: "approve" as const,
    };
    await reactTo(portsOn(a), { ...at, person: "ana" });
    await reactTo(portsOn(a), { ...at, person: "bea" });
    const [archived, started] = await Promise.all([
      setArchived(portsOn(a), first.artifact, "ana", true),
      startFlow(portsOn(b), "bea", "second", first.artifact),
    ]);
    const outcome = [
      isRefusal(archived) ? archived.code : "archived",
      isRefusal(started) ? started.code : "started",
    ];
    expect([
      ["archived", "artifact-archived"],
      ["artifact-busy", "started"],
    ]).toContainEqual(outcome);
    const [row] = await a<{ archived: boolean; going: boolean }[]>`
      select archived_at is not null as archived,
        current_flow_run is not null as going
      from quatilo.artifacts where id = ${first.artifact}`;
    expect(row?.archived && row?.going).toBe(false);
  }
});

test("two reactions at once on one step are both counted, and the step finishes once", async () => {
  const started = await startFlow(portsOn(a), "ana", "review", null);
  if (isRefusal(started)) throw new Error(started.message);
  const at = {
    flowRun: started.flowRun,
    step: "spec",
    version: 1,
    kind: "approve" as const,
  };
  const [x, y] = await Promise.all([
    reactTo(portsOn(a), { ...at, person: "ana" }),
    reactTo(portsOn(b), { ...at, person: "bea" }),
  ]);
  const states = [x, y]
    .map((r) => (isRefusal(r) ? r.code : r.state))
    .toSorted();
  expect(states).toEqual(["finished", "open"]);
  const store = postgresFactStore(a);
  const facts = await store.transaction(async (tx) => ({
    commit: false,
    result: await store.ofFlowRun(tx, started.flowRun),
  }));
  expect(facts.filter((fact) => fact.type === "step.finished")).toHaveLength(1);
});

test("two submissions at once start exactly one revision", async () => {
  const started = await startFlow(portsOn(a, true), "ana", "review", null);
  if (isRefusal(started)) throw new Error(started.message);
  const at = {
    flowRun: started.flowRun,
    step: "spec",
    version: 1,
    kind: "request-revision" as const,
  };
  const [x, y] = await Promise.all([
    reactTo(portsOn(a, true), { ...at, person: "ana" }),
    reactTo(portsOn(b, true), { ...at, person: "bea" }),
  ]);
  expect(
    [x, y].map((r) => (isRefusal(r) ? r.code : r.state)).toSorted(),
  ).toEqual(["open", "writing"]);
  const [row] = await a<{ n: number }[]>`
    select count(*)::int as n from quatilo.rounds where flow_run = ${started.flowRun}`;
  expect(row?.n).toBe(1);
});

test("a read holds a write off until it ends, so it sees one state of the artifact", async () => {
  const started = await startFlow(portsOn(a), "ana", "review", null);
  if (isRefusal(started)) throw new Error(started.message);
  const store = createPostgresStudioStore(a);
  let release!: () => void;
  const held = new Promise<void>((r) => {
    release = r;
  });
  const reading = store.transaction(async (tx) => {
    await store.loadArtifact(tx, started.artifact, false);
    await held;
    return { commit: false, result: null };
  });
  await Bun.sleep(100);
  let written = false;
  const writing = reactTo(portsOn(b), {
    flowRun: started.flowRun,
    step: "spec",
    version: 1,
    kind: "approve",
    person: "ana",
  }).then(() => {
    written = true;
  });
  await Bun.sleep(300);
  expect(written).toBe(false);
  release();
  await reading;
  await writing;
  expect(written).toBe(true);
});
