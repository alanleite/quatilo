// The Orchestrator's use cases on the fakes, with helpers that play Studio's
// facts and the Runner's attempt ends.
import type { OrchestratorPorts } from "../../src/app/context.ts";
import { type FactRead, handleFact } from "../../src/app/handle-fact.ts";
import {
  followPullRequests,
  handlePullRequestFact,
  type PullRequestFact,
} from "../../src/app/follow-pull-requests.ts";
import { watchMerges } from "../../src/app/watch-merges.ts";
import { type Event, isFactReadRefused } from "../../src/domain/facts.ts";
import type { ExecutionRun } from "../../src/domain/run.ts";
import { createFakeClock } from "../../src/testing/clock.fake.ts";
import { createFakeCodeHost } from "../../src/testing/code-host.fake.ts";
import { createFakeContentStore } from "../../src/testing/content-store.fake.ts";
import { createFakeFacts } from "../../src/testing/facts.fake.ts";
import {
  createFakeDatabase,
  type FakeTx,
} from "../../src/testing/fake-database.ts";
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
import { createFakeIds } from "../../src/testing/ids.fake.ts";
import { createFakeOrchestratorStore } from "../../src/testing/orchestrator-store.fake.ts";
import { createFakeWorkRequests } from "../../src/testing/work-requests.fake.ts";
import { createFakeWorkspace } from "../../src/testing/workspace.fake.ts";

export const token = "ghp_fake_token_never_shown";

export function orchestrator() {
  const db = createFakeDatabase();
  const facts = createFakeFacts(db);
  const content = createFakeContentStore();
  const workspace = createFakeWorkspace({
    listeners: { "implement-after-change.yaml": listenerYaml },
    executions: { "implement.yaml": implementYaml },
    services: { "api.yaml": apiYaml, "web.yaml": webYaml },
    skills: [...skills],
    models: modelsYaml,
    opencode: opencodeJson,
    env: `QUATILO_GITHUB_TOKEN=${token}\n`,
  });
  const code = createFakeCodeHost(token);
  const clock = createFakeClock();
  const reports: string[] = [];
  let contentPort: OrchestratorPorts<FakeTx>["content"] = content;
  let capabilitiesPort: OrchestratorPorts<FakeTx>["capabilities"];
  let codeHostPort: OrchestratorPorts<FakeTx>["codeHost"] = code.host;
  const ports: OrchestratorPorts<FakeTx> = {
    store: createFakeOrchestratorStore(db),
    work: createFakeWorkRequests(db),
    facts,
    get content() {
      return contentPort;
    },
    get capabilities() {
      return capabilitiesPort;
    },
    workspace,
    get codeHost() {
      return codeHostPort;
    },
    clock,
    ids: createFakeIds(),
    report: (line) => reports.push(line),
  };
  let factCount = 0;
  const nextFactId = () => {
    factCount += 1;
    return `30000000-0000-4000-8000-${factCount.toString(16).padStart(12, "0")}`;
  };

  const handle = (fact: FactRead) =>
    db.transaction(async (tx) => {
      const result = await handleFact(ports, fact, tx);
      return { commit: !isFactReadRefused(result), result };
    });

  const seed = (events: readonly Event[]) =>
    db.transaction(async (tx) => {
      facts.seed(tx, events);
      return { commit: true, result: undefined };
    });

  /** Studio's facts of an approved `change`, then its `flow-run.finished` read by the Orchestrator. */
  async function approve(artifact: string, events = approvedChange(artifact)) {
    await db.transaction(async (tx) => {
      tx.state.knownArtifacts.add(artifact);
      return { commit: true, result: null };
    });
    await seed(events);
    const finished = events.at(-1) as Event;
    await handle(finished as unknown as FactRead);
  }

  const runs = (): ExecutionRun[] => [...db.committed().runs.values()];
  const run = (): ExecutionRun => {
    const all = runs();
    if (all.length !== 1)
      throw new Error(`expected one run, found ${all.length}`);
    return all[0] as ExecutionRun;
  };
  const work = () =>
    db.committed().work as (Event & { payload: Record<string, unknown> })[];
  const factTypes = (artifact?: string) =>
    db
      .committed()
      .facts.filter(
        (f) =>
          f.event.producer === "orchestrator" &&
          (artifact === undefined || f.event.artifact === artifact),
      )
      .map((f) => f.event.type as string);
  const orchestratorFacts = () =>
    db
      .committed()
      .facts.filter((f) => f.event.producer === "orchestrator")
      .map((f) => f.event as Event & { payload: Record<string, unknown> });

  type Ending =
    | Readonly<{ outcome: unknown }>
    | Readonly<{ givenUp: string }>
    | Readonly<{ notSucceeded: string }>
    | Readonly<{ noFile: true }>;

  /** Plays the Runner: ends the work item's attempt as `run.attempt-ended` says. */
  async function endItem(workItem: string, ending: Ending) {
    const files =
      "outcome" in ending
        ? [
            {
              path: "outcome.json",
              hash: await content.put(
                new TextEncoder().encode(
                  typeof ending.outcome === "string"
                    ? ending.outcome
                    : JSON.stringify(ending.outcome),
                ),
              ),
              size: 1,
            },
          ]
        : [
            {
              path: "notes.md",
              hash: await content.put(new Uint8Array([1])),
              size: 1,
            },
          ];
    const succeeded = "outcome" in ending || "noFile" in ending;
    const payload =
      "givenUp" in ending
        ? {
            runId: workItem,
            attempt: 3,
            ending: "result",
            item: "given-up",
            result: {
              outcome: "failed",
              diagnostic: ending.givenUp,
              output: null,
            },
            attempts: [
              { attempt: 3, ending: "failed", diagnostic: ending.givenUp },
            ],
          }
        : {
            runId: workItem,
            attempt: 1,
            ending: "result",
            item: succeeded ? "completed" : "waiting",
            result: succeeded
              ? { outcome: "succeeded", diagnostic: null, output: { files } }
              : {
                  outcome: "failed",
                  diagnostic: (ending as { notSucceeded: string }).notSucceeded,
                  output: null,
                },
            attempts: null,
          };
    await handle({
      id: nextFactId(),
      type: "run.attempt-ended",
      causedBy: workItem,
      payload,
    });
  }

  /** Ends the step the run waits for. */
  const endWaiting = (ending: Ending) =>
    endItem(run().waiting as string, ending);

  const watch = () => watchMerges(ports);
  let pullRequestPosition = 0;
  /** Plays the reader `orchestrator-pull-requests` over every fact after its position. */
  async function readPullRequestFacts() {
    for (;;) {
      const next = db
        .committed()
        .facts.find((f) => f.order > pullRequestPosition);
      if (next === undefined) return;
      await db.transaction(async (tx) => {
        await handlePullRequestFact(
          ports,
          { ...next.event, order: next.order } as unknown as PullRequestFact,
          tx,
        );
        return { commit: true, result: null };
      });
      pullRequestPosition = next.order;
    }
  }
  const follow = async () => {
    await readPullRequestFacts();
    await followPullRequests(ports);
  };

  /** Plays the Runner: reports the pull request of a service for the work item, as the fact log holds it. */
  async function pullRequestReady(
    workItem: string,
    service: string,
    number: number,
    url: string,
  ) {
    const runId = db.committed().workItems.get(workItem);
    const flowRun =
      (runId === undefined ? undefined : db.committed().runs.get(runId))
        ?.flowRun ?? "fr-elsewhere";
    await seed([
      {
        id: nextFactId(),
        type: "run.pull-request-ready",
        version: 1,
        time: clock.now(),
        producer: "runner",
        actor: { kind: "component", id: "runner/r1" },
        flowRun,
        causedBy: workItem,
        payload: {
          runId: workItem,
          attempt: 1,
          service,
          number,
          url,
          opened: true,
        },
      },
    ]);
    await readPullRequestFacts();
  }

  return {
    ports,
    db,
    content,
    setContent: (value: OrchestratorPorts<FakeTx>["content"]) => {
      contentPort = value;
    },
    setCapabilities: (value: OrchestratorPorts<FakeTx>["capabilities"]) => {
      capabilitiesPort = value;
    },
    setCodeHost: (value: OrchestratorPorts<FakeTx>["codeHost"]) => {
      codeHostPort = value;
    },
    workspace,
    code,
    clock,
    reports,
    handle,
    seed,
    seedRaw: (events: readonly Event[]) =>
      db.transaction(async (tx) => {
        facts.seedRaw(tx, events);
        return { commit: true, result: undefined };
      }),
    approve,
    runs,
    run,
    work,
    factTypes,
    orchestratorFacts,
    endItem,
    endWaiting,
    watch,
    follow,
    followPass: () => followPullRequests(ports),
    pullRequestReady,
    readPullRequestFacts,
  };
}

export const done = { outcome: { outcome: "done" } };
export const failed = (reason: string) => ({
  outcome: { outcome: "failed", reason },
});
