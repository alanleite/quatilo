// Studio on its fakes, driven through the API as a client would, with a
// test playing the Runner by ending the work items Studio enqueued. Every
// answer, and every request Studio accepts, is checked against the OpenAPI
// document (apps/studio/openapi.yaml).
import { expect } from "bun:test";
import { addAccount } from "../../src/app/accounts.ts";
import type { StudioPorts } from "../../src/app/context.ts";
import { handleFact } from "../../src/app/handle-fact.ts";
import { type Handled, handleRequest } from "../../src/app/handle-request.ts";
import { createFakeArtifactEvents } from "../../src/testing/artifact-events.fake.ts";
import { createFakeAuthentication } from "../../src/testing/authentication.fake.ts";
import { createFakeClock } from "../../src/testing/clock.fake.ts";
import { createFakeContentStore } from "../../src/testing/content-store.fake.ts";
import { createFakeFacts } from "../../src/testing/facts.fake.ts";
import {
  createFakeDatabase,
  type FakeTx,
} from "../../src/testing/fake-database.ts";
import {
  catalogYaml,
  ideaYaml,
  modelsYaml,
  opencodeJson,
  optionsYaml,
  reviewYaml,
  teamYaml,
} from "../../src/testing/fixtures.ts";
import { createFakeIds } from "../../src/testing/ids.fake.ts";
import { createFakeRoles } from "../../src/testing/roles.fake.ts";
import { createFakeStudioStore } from "../../src/testing/studio-store.fake.ts";
import { createFakeWorkRequests } from "../../src/testing/work-requests.fake.ts";
import { createFakeWorkspace } from "../../src/testing/workspace.fake.ts";
import { exchangeProblems, openApi } from "../openapi.ts";

export type Body = Record<string, unknown> & {
  error?: { code: string; message: string; problems?: string[] };
};

export function studio() {
  const db = createFakeDatabase();
  const content = createFakeContentStore(db);
  const clock = createFakeClock();
  const roles = createFakeRoles(
    Object.fromEntries(teamYaml.members.map((m) => [m.username, m.roles])),
  );
  const workspace = createFakeWorkspace({
    catalog: { parsed: structuredClone(catalogYaml) },
    options: { parsed: structuredClone(optionsYaml) },
    models: { parsed: structuredClone(modelsYaml) },
    opencode: { parsed: structuredClone(opencodeJson) },
    flows: [
      { file: "idea.yaml", content: { parsed: structuredClone(ideaYaml) } },
      { file: "review.yaml", content: { parsed: structuredClone(reviewYaml) } },
    ],
    teams: [{ file: "team.yaml", content: { parsed: teamYaml } }],
  });
  const ports: StudioPorts<FakeTx> = {
    store: createFakeStudioStore(db),
    work: createFakeWorkRequests(db),
    facts: createFakeFacts(db),
    artifactEvents: createFakeArtifactEvents(db),
    content: content.store,
    workspace: workspace.workspace,
    auth: createFakeAuthentication(),
    roles: roles.roles,
    clock: clock.clock,
    ids: createFakeIds(),
  };
  const tokens = new Map<string, string>();
  /** Every JSON answer, so a test can check none holds a hash. */
  const answers: unknown[] = [];

  async function call(
    method: string,
    path: string,
    person: string | null,
    body?: unknown,
  ): Promise<{ status: number; body: Body }> {
    const [pathname = path, query] = path.split("?");
    const archived = new URLSearchParams(query ?? "").getAll("archived");
    const handled: Handled = await handleRequest(ports, {
      method,
      path: pathname,
      query: Object.fromEntries(
        [...new Set(new URLSearchParams(query ?? "").keys())].map((key) => [
          key,
          new URLSearchParams(query ?? "").getAll(key),
        ]),
      ),
      archived: archived.length > 1 ? "" : (archived[0] ?? null),
      authorization:
        person === null ? null : `Bearer ${tokens.get(person) ?? "none"}`,
      body,
    });
    const streamed =
      "stream" in handled ||
      "collectionStream" in handled ||
      "eventStream" in handled;
    expect(
      exchangeProblems(openApi, {
        method,
        path: pathname,
        status: streamed ? 200 : handled.status,
        answer: streamed
          ? { kind: "stream" }
          : "file" in handled
            ? { kind: "file", contentType: handled.contentType }
            : handled.body === null
              ? { kind: "empty" }
              : { kind: "json", body: handled.body },
        request: body,
      }),
    ).toEqual([]);
    if (streamed) return { status: 200, body: { stream: true } };
    if ("file" in handled)
      return {
        status: 200,
        body: { file: new TextDecoder().decode(handled.file) },
      };
    answers.push(handled.body);
    return { status: handled.status, body: (handled.body ?? {}) as Body };
  }

  async function signIn(person: string, password = "a-long-password") {
    await addAccount(ports, person, password);
    const answer = await call("POST", "/sessions", null, {
      username: person,
      password,
    });
    expect(answer.status).toBe(201);
    tokens.set(person, answer.body.token as string);
  }

  const committed = () => db.committed();

  /** The work items enqueued so far, oldest first. */
  let workOffset = 0;
  const work = () => committed().work.slice(workOffset);
  const markWork = () => {
    workOffset = committed().work.length;
  };

  /** Ends a work item as the Runner would, then lets Studio's reader handle the fact. */
  async function endItem(
    workItem: string,
    ending:
      | Readonly<{
          kind: "completed";
          attempt?: number;
          files: Record<string, string>;
          ran?: Readonly<Record<string, unknown>> | null;
        }>
      | Readonly<{ kind: "given-up"; attempts: number }>
      | Readonly<{ kind: "waiting" }>,
  ) {
    const files =
      ending.kind === "completed"
        ? Object.entries(ending.files).map(([path, text]) => ({
            path,
            hash: content.put(text),
            size: new TextEncoder().encode(text).byteLength,
          }))
        : [];
    const fact = {
      type: "run.attempt-ended",
      causedBy: workItem,
      payload: {
        item: ending.kind,
        ending: "result",
        result:
          ending.kind === "completed"
            ? {
                attempt: ending.attempt ?? 1,
                outcome: "succeeded",
                output: { files },
                ...(ending.ran === undefined ? {} : { ran: ending.ran }),
              }
            : null,
        attempts:
          ending.kind === "given-up"
            ? Array.from({ length: ending.attempts }, (_, i) => ({
                attempt: i + 1,
                ending: "failed",
                diagnostic: "timeout",
              }))
            : null,
      },
    };
    await ports.store.transaction(async (tx) => {
      await handleFact(ports, fact, tx);
      if (ending.kind !== "waiting") tx.state.finishedWork.add(workItem);
      return { commit: true, result: null };
    });
  }

  /** A Runner named `runner` starts `attempt` of a work item: its `run.validated` fact. */
  async function startAttempt(
    workItem: string,
    attempt: number,
    runner: string,
  ) {
    const fact = {
      type: "run.validated",
      causedBy: workItem,
      actor: { kind: "component", id: `runner/${runner}` },
      payload: { runId: workItem, attempt },
    };
    await ports.store.transaction(async (tx) => {
      await handleFact(ports, fact, tx);
      return { commit: true, result: null };
    });
  }

  return {
    ports,
    call,
    signIn,
    work,
    markWork,
    endItem,
    startAttempt,
    committed,
    content,
    clock,
    roles,
    workspace,
    answers,
  };
}

export type Studio = ReturnType<typeof studio>;

/** A valid `fields.json` for the idea flow's AI step, with one added input. */
export const shapedFields = (extra: readonly unknown[] = []) =>
  JSON.stringify({
    fields: [
      {
        name: "problem",
        component: "textarea",
        props: { label: "Problem" },
        readOnly: true,
        required: true,
        value: "Checkout is slow",
      },
      {
        name: "audience",
        component: "textarea",
        props: { label: "Audience" },
        readOnly: true,
        required: true,
        value: "Buyers",
      },
      ...extra,
    ],
  });

export const question = {
  name: "which-page",
  component: "text",
  props: { label: "Which page is slowest?" },
  readOnly: false,
  required: true,
};

/** Starts the idea flow, submits its form and approves its revised version. */
export async function ideaAtShape(
  s: Studio,
  person = "ana",
  beforeApproval?: () => void,
) {
  const started = await s.call("POST", "/flow-runs", person, { flow: "idea" });
  expect(started.status).toBe(201);
  const flowRun = started.body.flowRun as string;
  const step = `/flow-runs/${flowRun}/steps/describe`;
  expect(
    (
      await s.call("PUT", `${step}/inputs/idea`, person, {
        version: 1,
        value: "Faster checkout",
      })
    ).status,
  ).toBe(204);
  const reacted = await s.call("POST", `${step}/reactions`, person, {
    version: 1,
    reaction: "request-revision",
  });
  expect(reacted.body).toEqual({ state: "writing" });
  const item = s.work().at(-1);
  if (!item) throw new Error("missing revision work");
  await s.endItem(item.event.id as string, {
    kind: "completed",
    files: {
      "fields.json": JSON.stringify({
        fields: [
          {
            name: "idea",
            component: "textarea",
            props: { label: "What is the idea?" },
            readOnly: true,
            required: true,
            value: "Faster checkout",
          },
        ],
      }),
    },
  });
  s.markWork();
  beforeApproval?.();
  expect(
    (
      await s.call("POST", `${step}/reactions`, person, {
        version: 2,
        reaction: "approve",
      })
    ).body,
  ).toEqual({ state: "finished" });
  return { flowRun, artifact: started.body.artifact as string };
}
