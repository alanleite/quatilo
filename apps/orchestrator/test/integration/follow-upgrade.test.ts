// Pull requests from before the upgrade (specs/112-merged-outside): after
// the ordered migration, the reader `orchestrator-pull-requests` reads the
// log from its first fact and follows each pull request the Runner reported
// whose merge or close no fact records, and the Orchestrator's first pass on
// PostgreSQL records what the code host shows. No fact changes.
import { beforeEach, expect, test } from "bun:test";
import {
  createReader,
  isFactWriteRefused,
  postgresFactStore,
  systemClock,
  writeFacts,
} from "@quatilo/fact-log";
import type { TransactionSql } from "postgres";
import { createLogFacts } from "../../src/adapters/log-facts.ts";
import { createPostgresContent } from "../../src/adapters/postgres-content.ts";
import { createPostgresOrchestratorStore } from "../../src/adapters/postgres-orchestrator-store.ts";
import { createQueueWorkRequests } from "../../src/adapters/queue-work-requests.ts";
import { uuidIds } from "../../src/adapters/uuid-ids.ts";
import {
  followPullRequests,
  handlePullRequestFact,
  type PullRequestFact,
  pullRequestReaderName,
} from "../../src/app/follow-pull-requests.ts";
import type { Event } from "../../src/domain/facts.ts";
import type { ExecutionRun } from "../../src/domain/run.ts";
import { createFakeClock } from "../../src/testing/clock.fake.ts";
import {
  createFakeCodeHost,
  pullUrl,
} from "../../src/testing/code-host.fake.ts";
import {
  apiRepository,
  apiYaml,
  implementYaml,
  listenerYaml,
  modelsYaml,
  opencodeJson,
  skills,
  webRepository,
  webYaml,
} from "../../src/testing/fixtures.ts";
import { dispatchedRun } from "../../src/testing/orchestrator-store.contract.ts";
import { createFakeWorkspace } from "../../src/testing/workspace.fake.ts";
import { prepareDatabase } from "../../../../scripts/db-prepare.ts";
import { admin, pool, recreate, urlAs } from "./setup.ts";

const components = pool(urlAs("components"), 4);
const owner = admin();
const facts = postgresFactStore(components);
const migration = "005-orchestrator-followed-pull-requests";
const token = "ghp_fake_token_never_shown";

beforeEach(recreate);

/** The database as it was before the migration: no followed pull requests and no history of it. */
async function before(): Promise<void> {
  await owner`drop table quatilo.followed_pull_requests`;
  await owner`delete from quatilo.schema_history where name = ${migration}`;
}

/** A finished run on the artifact, saved with its first work item. */
async function finishedRun(artifact: string): Promise<ExecutionRun> {
  const run = dispatchedRun(artifact);
  const store = createPostgresOrchestratorStore(components);
  await store.transaction(async (tx) => {
    await store.saveRun(tx, run);
    await store.saveRun(tx, { ...run, state: "finished", revision: 1 });
    return { commit: true, result: null };
  });
  return run;
}

const ready = (
  run: ExecutionRun,
  service: string,
  repository: string,
  number: number,
): Event => ({
  id: crypto.randomUUID(),
  type: "run.pull-request-ready",
  version: 1,
  time: new Date().toISOString(),
  producer: "runner",
  actor: { kind: "component", id: "runner/r1" },
  flowRun: run.flowRun,
  causedBy: run.waiting,
  payload: {
    runId: run.waiting,
    attempt: 1,
    service,
    number,
    url: pullUrl(repository, number),
    opened: true,
  },
});

const closedAfterReopening = (run: ExecutionRun, number: number): Event => ({
  id: crypto.randomUUID(),
  type: "pull-request.closed",
  version: 1,
  time: new Date().toISOString(),
  producer: "orchestrator",
  actor: { kind: "component", id: "orchestrator" },
  artifact: run.artifact,
  flowRun: run.flowRun,
  payload: {
    executionRun: run.id,
    service: "web",
    repository: webRepository,
    number,
    url: pullUrl(webRepository, number),
    branchDeleted: true,
  },
});

async function write(events: readonly Event[]): Promise<void> {
  await facts.transaction(async (tx) => {
    const written = await writeFacts(facts, tx, events);
    if (isFactWriteRefused(written)) throw new Error(JSON.stringify(written));
    return { commit: true, result: null };
  });
}

const ofArtifact = (artifact: string) =>
  facts.transaction(async (tx) => ({
    commit: false,
    result: await facts.ofArtifact(tx, artifact),
  }));

test("after the upgrade the reader follows what was reported and not yet ended, and the first pass records a merge made before it", async () => {
  await before();
  const run = await finishedRun("art-upgrade-1");
  const code = createFakeCodeHost(token);
  const api = code.control.open(apiRepository, {
    branch: run.branch,
    base: "main",
    head: "a1",
  });
  const web = code.control.open(webRepository, {
    branch: run.branch,
    base: "main",
    head: "w1",
  });
  await write([
    ready(run, "api", apiRepository, api),
    ready(run, "web", webRepository, web),
    closedAfterReopening(run, web),
  ]);
  code.control.closeOutside(webRepository, web, { by: null, at: null });
  code.control.mergeOutside(apiRepository, api, {
    by: "rosa",
    at: "2026-12-01T09:00:00Z",
    commit: "c0ffee",
  });
  const factsBefore = await ofArtifact("art-upgrade-1");

  expect(
    await prepareDatabase(owner, undefined, undefined, { coordinated: true }),
  ).toBe("migrated");
  expect(await ofArtifact("art-upgrade-1")).toEqual(factsBefore);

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
      env: `QUATILO_GITHUB_TOKEN=${token}\n`,
    }),
    codeHost: code.host,
    clock: createFakeClock(),
    ids: uuidIds,
    report: (line: string) => reports.push(line),
  };
  const last = factsBefore.at(-1)?.order ?? 0;
  const reader = createReader(facts, systemClock, {
    name: pullRequestReaderName,
    pollIntervalMs: 20,
    handle: (fact, tx) =>
      handlePullRequestFact(
        ports,
        fact as unknown as PullRequestFact,
        tx as TransactionSql,
      ),
  });
  const reading = reader.run();
  const deadline = Date.now() + 10_000;
  while (
    (await facts.transaction(async (tx) => ({
      commit: false,
      result: await facts.lockPosition(tx, pullRequestReaderName),
    }))) < last
  ) {
    if (Date.now() > deadline) throw new Error("the reader did not catch up");
    await Bun.sleep(20);
  }
  await reader.stop();
  expect(await reading).toBeUndefined();
  expect([
    ...(await owner`select artifact, service, number, execution_run::text as run
      from quatilo.followed_pull_requests`),
  ]).toEqual([
    { artifact: "art-upgrade-1", service: "api", number: api, run: run.id },
  ]);

  await followPullRequests(ports);
  expect(reports).toEqual([]);
  const recorded = (await ofArtifact("art-upgrade-1")).filter((f) =>
    String(f.type).startsWith("pull-request."),
  );
  expect(recorded.map((f) => f.type)).toEqual([
    "pull-request.closed",
    "pull-request.merged",
  ]);
  expect(recorded[1]?.payload).toEqual({
    executionRun: run.id,
    service: "api",
    repository: apiRepository,
    number: api,
    url: pullUrl(apiRepository, api),
    commit: "c0ffee",
    outside: { by: "rosa", at: "2026-12-01T09:00:00Z" },
  });
  expect([
    ...(await owner`select 1 from quatilo.followed_pull_requests`),
  ]).toEqual([]);
});
