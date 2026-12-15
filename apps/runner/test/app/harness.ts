// A run of `runStep` on the in-memory fakes of every port, for the fast tests
// of `test/app/`. The fake clock makes timeouts and graces deterministic, and
// hooks script what OpenCode, Docker and the disk do while the run goes on.

import { type RunPorts, runStep } from "../../src/app/run-step.ts";
import { cancellationFrom } from "../../src/domain/cancellation.ts";
import type { CommandEnd } from "../../src/domain/command.ts";
import { exitCode } from "../../src/domain/command.ts";
import { type RunnerConfig, validateConfig } from "../../src/domain/config.ts";
import type { RunEvent } from "../../src/domain/events.ts";
import type { EvidenceDocument } from "../../src/domain/evidence.ts";
import { testOwner } from "../fixtures/requests.ts";

type EventType = RunEvent["type"];

import type { Service } from "../../src/domain/code.ts";
import { containerName, runName } from "../../src/domain/names.ts";
import type { Connection } from "../../src/domain/observed.ts";
import type { StepRequest } from "../../src/domain/request.ts";
import type { RunResult } from "../../src/domain/result.ts";
import type { AgentSession } from "../../src/ports.ts";
import {
  createFakeAgentSession,
  type FakeProviderFailure,
} from "../../src/testing/agent-session.fake.ts";
import { createFakeClock } from "../../src/testing/clock.fake.ts";
import {
  createFakeCodeHost,
  type FakeCodeHost,
} from "../../src/testing/code-host.fake.ts";
import { createFakeContainers } from "../../src/testing/containers.fake.ts";
import {
  createFakeContentStore,
  sha256,
} from "../../src/testing/content-store.fake.ts";
import { createFakeIds } from "../../src/testing/ids.fake.ts";
import {
  createFakeRepositories,
  type FakeRepositories,
} from "../../src/testing/repositories.fake.ts";
import { createFakeRunEvents } from "../../src/testing/run-events.fake.ts";
import { createFakeRunFolders } from "../../src/testing/run-folders.fake.ts";
import { createFakeWorkSource } from "../../src/testing/work-source.fake.ts";

export const image = `quatilo.test/opencode@sha256:${"1".repeat(64)}`;
const fakePassword = "fake-password-0000";

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

export const hashOf = (text: string): string => sha256(encode(text));

/** The input files the default request names, planted in the store. */
export const inputFiles = {
  "brief.md": "# Brief\n",
  "images/flow.png": "png bytes",
  "notes.txt": "notes",
} as const;

export function makeRequest(
  overrides: Partial<Omit<StepRequest, "session">> & {
    session?: Partial<StepRequest["session"]>;
  } = {},
): StepRequest {
  const { session, ...rest } = overrides;
  return {
    runId: "run-7f3a",
    attempt: 1,
    session: {
      instructions: "Write the first version of the spec.",
      skill: "write-output",
      model: "openrouter/anthropic/claude-haiku-5.5",
      contextLimit: 200000,
      timeoutSeconds: 1800,
      ...session,
    },
    versions: [
      {
        name: "brief",
        version: 2,
        files: [
          { path: "brief.md", hash: hashOf(inputFiles["brief.md"]) },
          {
            path: "images/flow.png",
            hash: hashOf(inputFiles["images/flow.png"]),
          },
        ],
      },
      {
        name: "notes",
        version: 1,
        files: [{ path: "notes.txt", hash: hashOf(inputFiles["notes.txt"]) }],
      },
    ],
    input: { comment: "Keep the first release small." },
    ...rest,
  };
}

export function makeConfig(
  overrides: Partial<Record<keyof RunnerConfig, unknown>> = {},
): RunnerConfig {
  const config = validateConfig({
    image,
    runsFolder: "/runs",
    credentialsFolder: "/secrets/ai-providers",
    ...overrides,
  });
  if ("kind" in config) throw new Error(config.problems.join("; "));
  return config;
}

type Hook = (call: number) => void | Promise<void>;

export type HarnessOptions = Readonly<{
  request?: StepRequest;
  config?: Partial<Record<keyof RunnerConfig, unknown>>;
  keep?: boolean;
  /** Plant the request's input files in the store; true by default. */
  plantInputs?: boolean;
  failResultWrite?: boolean;
  /** Whether the configured image is on the machine; true by default. */
  imagePresent?: boolean;
  /** Whether the run's cancel came from a lost lease. */
  leaseLost?: () => boolean;
  /** The workspace's services a code request uses (spec 015). */
  services?: readonly Service[];
  /** Whether the Runner has Git and a code host; true by default. */
  codeConfigured?: boolean;
  /** Remotes and pull requests shared with another run, such as an earlier attempt. */
  repositories?: FakeRepositories;
  codeHost?: FakeCodeHost;
  /** Models whose provider fails the main session's calls, by model. */
  failures?: Readonly<Record<string, FakeProviderFailure>>;
}>;

export function harness(options: HarnessOptions = {}) {
  const request = options.request ?? makeRequest();
  const config = makeConfig(options.config);
  const clock = createFakeClock();
  const ids = createFakeIds();
  const store = createFakeContentStore();
  const folders = createFakeRunFolders({
    runsFolder: config.runsFolder,
    runsAtOnce: config.runsAtOnce,
  });
  const containers = createFakeContainers();
  if (options.imagePresent !== false) containers.addImage(config.image);
  const agent = createFakeAgentSession(fakePassword, {}, options.failures);
  const events = createFakeRunEvents();
  const repositories = options.repositories ?? createFakeRepositories();
  const codeHost = options.codeHost ?? createFakeCodeHost();
  const work = createFakeWorkSource({
    step: JSON.stringify(request),
    failWrite: options.failResultWrite === true,
  });
  const controller = new AbortController();
  const name = runName(request);
  const container = containerName(request);
  if (options.plantInputs !== false)
    for (const text of Object.values(inputFiles))
      store.plant(hashOf(text), encode(text));

  const snapshotHooks: Hook[] = [];
  let snapshotCalls = 0;
  const snapshotTimes: number[] = [];
  let takePlaceCalls = 0;

  /** The password the Runner gave the last container it started. */
  const startedPassword = (): string | undefined =>
    containers.started().at(-1)?.env.OPENCODE_SERVER_PASSWORD;

  // The fake server knows one password; the Runner must call it with the one
  // it gave the container, which the bridge checks and then translates.
  const bridge = (c: Connection): Connection =>
    c.password === startedPassword() ? { ...c, password: fakePassword } : c;
  const base = agent.session;
  const session: AgentSession = {
    ready: (c) => base.ready(bridge(c)),
    connectExternal: (c, p, t, s) => base.connectExternal(bridge(c), p, t, s),
    externalModel: (c, m, t, s) => base.externalModel(bridge(c), m, t, s),
    create: (c, input) => base.create(bridge(c), input),
    send: (c, input) => base.send(bridge(c), input),
    arrival: (c, s, m) => base.arrival(bridge(c), s, m),
    snapshot: async (c, mainId, since) => {
      snapshotCalls += 1;
      snapshotTimes.push(clock.clock.now().epochMs);
      for (const hook of snapshotHooks) await hook(snapshotCalls);
      return base.snapshot(bridge(c), mainId, since);
    },
    interrupt: (c, s) => base.interrupt(bridge(c), s),
    switchModel: (c, s, m) => base.switchModel(bridge(c), s, m),
    resume: (c, input) => base.resume(bridge(c), input),
    refuse: (c, p) => base.refuse(bridge(c), p),
    stopAll: (c, m) => base.stopAll(bridge(c), m),
    runSessions: (c, m) => base.runSessions(bridge(c), m),
    read: (c, s) => base.read(bridge(c), s),
  };

  const ports: RunPorts = {
    workSource: work.source,
    contentStore: store.store,
    runFolders: {
      ...folders.folders,
      takePlace: (cancellation) => {
        takePlaceCalls += 1;
        return folders.folders.takePlace(cancellation);
      },
    },
    containers: containers.containers,
    agentSession: session,
    runEvents: events.events,
    clock: clock.clock,
    ids,
    code:
      options.codeConfigured === false
        ? null
        : { repositories: repositories.repositories, codeHost: codeHost.host },
  };

  const h = {
    repositories,
    codeHost,
    request,
    config,
    clock,
    store,
    folders,
    containers,
    agent,
    events,
    work,
    controller,
    name,
    container,
    ports,
    /** The main session's id, once the Runner created it. */
    mainId: (): string => {
      const sent = events
        .emitted()
        .find((e) => e.type === "run.instructions-sent");
      if (sent?.type === "run.instructions-sent") return sent.sessionId;
      throw new Error("the instructions were not sent yet");
    },
    /** Runs `hook` before each snapshot the Runner reads, with the call's number. */
    onSnapshot: (hook: Hook) => {
      snapshotHooks.push(hook);
    },
    snapshotCalls: () => snapshotCalls,
    snapshotTimes: () => [...snapshotTimes],
    takePlaceCalls: () => takePlaceCalls,
    cancel: () => controller.abort(),
    /** Plants a file in the run folder, as the session would write it. */
    plantFile: (path: string, text: string) =>
      folders.plant(name, path, { kind: "file", text }),
    run: (
      customize: (ports: RunPorts) => RunPorts = (p) => p,
    ): Promise<CommandEnd> =>
      runStep({
        ports: customize(ports),
        config,
        request,
        workspace: "/ws",
        user: { uid: 501, gid: 20 },
        owner: testOwner(),
        claim: {
          step: { kind: "read", raw: request },
          item: null,
          lease: null,
        },
        ...(options.leaseLost === undefined
          ? {}
          : { leaseLost: options.leaseLost }),
        keep: options.keep === true,
        cancellation: cancellationFrom(controller.signal),
        ...(options.services === undefined
          ? {}
          : { services: options.services }),
      }),
    result: (): RunResult => {
      const results = work.results();
      if (results.length !== 1)
        throw new Error(`expected one result, got ${results.length}`);
      return results[0] as RunResult;
    },
    eventTypes: (): readonly EventType[] => events.emitted().map((e) => e.type),
    eventsOf: <T extends EventType>(type: T) =>
      events.emitted().filter((e) => e.type === type) as Extract<
        RunEvent,
        { type: T }
      >[],
    /** The evidence document the result names, read back from the store. */
    evidence: async (): Promise<EvidenceDocument> => {
      const hash = h.result().evidence?.messages;
      if (hash === undefined) throw new Error("no evidence");
      const read = await store.store.read(hash);
      if (read.kind !== "found") throw new Error(`evidence ${read.kind}`);
      return JSON.parse(new TextDecoder().decode(read.bytes));
    },
    /** Whether a listing by the run's container name is empty. */
    containerGone: async (): Promise<boolean> => {
      const listed = await containers.containers.list(container);
      return listed !== "failed" && listed.length === 0;
    },
    exit: exitCode,
  };
  return h;
}

export type Harness = ReturnType<typeof harness>;

/** The happy path's output: two files, written while the session runs. */
export function writesOutput(h: Harness, at = 1) {
  h.onSnapshot((call) => {
    if (call !== at) return;
    h.plantFile("output/files/spec.md", "# Spec\n");
    h.plantFile("output/files/images/flow.txt", "flow\n");
  });
}

/** A promise that never settles, for a call that never answers. */
export const never = <T>(): Promise<T> => new Promise<T>(() => {});
