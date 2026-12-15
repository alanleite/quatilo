// A round's models from the workspace's models.yaml and the step's session,
// and the round that fails, enqueueing nothing, when they cannot be resolved
// (specs/018-workspace-models, contracts/models.md; FR-004, FR-005, SC-005).
import { describe, expect, test } from "bun:test";
import {
  ideaYaml,
  modelsYaml,
  opencodeJson,
} from "../../src/testing/fixtures.ts";
import { ideaAtShape, type Studio, shapedFields, studio } from "./harness.ts";

/** Gives the idea flow's AI step a session before the flow run starts. */
function withShapeSession(s: Studio, session: Record<string, unknown>) {
  const flow = structuredClone(ideaYaml);
  const steps: unknown[] = [flow.steps[0], { ...flow.steps[1], session }];
  s.workspace.files.flows = s.workspace.files.flows.map((f) =>
    f.file === "idea.yaml"
      ? { file: f.file, content: { parsed: { ...flow, steps } } }
      : f,
  );
}

async function roundSession(prepare: (s: Studio) => void) {
  const s = studio();
  await s.signIn("ana");
  prepare(s);
  const { models, opencode } = s.workspace.files;
  s.workspace.files.models = { parsed: structuredClone(modelsYaml) };
  s.workspace.files.opencode = { parsed: structuredClone(opencodeJson) };
  const { flowRun } = await ideaAtShape(s, "ana", () => {
    s.workspace.files.models = models;
    s.workspace.files.opencode = opencode;
  });
  const step = (await s.call("GET", `/flow-runs/${flowRun}/steps/shape`, "ana"))
    .body;
  const failed = s
    .committed()
    .facts.filter((f) => f.type === "round.failed")
    .map((f) => (f.payload as { problems: string[] }).problems);
  const session = (
    s.work()[0]?.event.payload as { session: Record<string, unknown> }
  )?.session;
  return { s, step, failed, session };
}

const fallback = { model: "opencode-go/claude-haiku-5-5", thinking: "low" };

describe("the round's models", () => {
  test("the workspace image reaches the work item", async () => {
    const { session } = await roundSession((s) => {
      s.workspace.files.models = {
        parsed: { ...modelsYaml, image: "company/session:local" },
      };
    });
    expect(session?.image).toBe("company/session:local");
  });
  test("a step that names nothing runs the default model with the default thinking", async () => {
    const { session } = await roundSession(() => {});
    expect(session).toMatchObject({
      model: "openrouter/anthropic/claude-haiku-5.5",
      thinking: "low",
      fallback,
      contextLimit: 200000,
      timeoutSeconds: 900,
    });
  });

  test("a step that names only a thinking runs the default model with it", async () => {
    const { session } = await roundSession((s) =>
      withShapeSession(s, { thinking: "high" }),
    );
    expect(session).toMatchObject({
      model: "openrouter/anthropic/claude-haiku-5.5",
      thinking: "high",
      fallback,
    });
  });

  test("a step that names only a model runs it with no thinking", async () => {
    const { session } = await roundSession((s) =>
      withShapeSession(s, { model: "openai/gpt-5.5" }),
    );
    expect(session).toMatchObject({ model: "openai/gpt-5.5", fallback });
    expect(session).not.toHaveProperty("thinking");
  });

  test("a step that names both runs its model with its thinking, its limits beating studio.yaml", async () => {
    const { session } = await roundSession((s) =>
      withShapeSession(s, {
        model: "openai/gpt-5.5",
        thinking: "high",
        contextLimit: 100000,
        timeoutSeconds: 60,
      }),
    );
    expect(session).toEqual({
      instructions: expect.any(String),
      skill: "shape-idea",
      model: "openai/gpt-5.5",
      thinking: "high",
      fallback,
      contextLimit: 100000,
      timeoutSeconds: 60,
    });
  });

  test("a fallback without thinking goes without thinking", async () => {
    const { session } = await roundSession((s) => {
      s.workspace.files.models = {
        parsed: {
          version: 1,
          default: { model: "openrouter/anthropic/claude-haiku-5.5" },
          fallback: { model: "opencode-go/claude-haiku-5-5" },
        },
      };
    });
    expect(session).toMatchObject({
      model: "openrouter/anthropic/claude-haiku-5.5",
      fallback: { model: "opencode-go/claude-haiku-5-5" },
    });
    expect(session).not.toHaveProperty("thinking");
    expect(session?.fallback).not.toHaveProperty("thinking");
  });
});

describe("a round whose models cannot be resolved fails, enqueueing nothing", () => {
  const refusals: readonly [string, (s: Studio) => void, RegExp][] = [
    [
      "a missing models.yaml",
      (s) => {
        s.workspace.files.models = { unreadable: "no such file" };
      },
      /^models\.yaml cannot be read: no such file$/,
    ],
    [
      "a models.yaml with an unknown key",
      (s) => {
        s.workspace.files.models = {
          parsed: {
            version: 1,
            default: { model: "openrouter/a" },
            fallback: { model: "opencode-go/b" },
            extra: true,
          },
        };
      },
      /^models\.yaml: /,
    ],
    [
      "a models.yaml without a fallback",
      (s) => {
        s.workspace.files.models = {
          parsed: { version: 1, default: { model: "openrouter/a" } },
        };
      },
      /^models\.yaml: fallback/,
    ],
    [
      "a fallback whose provider opencode.json does not declare",
      (s) => {
        s.workspace.files.opencode = {
          parsed: { provider: { openrouter: {} } },
        };
      },
      /^models\.yaml: fallback\.model: the provider opencode-go is not declared in opencode\.json$/,
    ],
    [
      "an opencode.json that cannot be read",
      (s) => {
        s.workspace.files.opencode = { unreadable: "not JSON: bad" };
      },
      /^opencode\.json cannot be read: not JSON: bad$/,
    ],
    [
      "an opencode.json whose provider is not an object",
      (s) => {
        s.workspace.files.opencode = { parsed: { provider: [] } };
      },
      /^opencode\.json: provider must be an object$/,
    ],
    [
      "a step model whose provider opencode.json does not declare",
      (s) => withShapeSession(s, { model: "nope/some-model" }),
      /^the step's model nope\/some-model: the provider nope is not declared in opencode\.json$/,
    ],
  ];

  for (const [name, prepare, problem] of refusals)
    test(name, async () => {
      const { s, step, failed } = await roundSession(prepare);
      expect(step.step).toMatchObject({ state: "failed" });
      expect(step.round).toMatchObject({ state: "failed", attempts: 0 });
      expect(s.work()).toEqual([]);
      expect(failed).toHaveLength(1);
      expect(failed[0]?.some((p) => problem.test(p))).toBe(true);
    });

  test("a missing models.yaml and an unreadable opencode.json are both named", async () => {
    const { failed } = await roundSession((s) => {
      s.workspace.files.models = { unreadable: "no such file" };
      s.workspace.files.opencode = { unreadable: "no such file" };
    });
    expect(failed).toEqual([
      [
        "models.yaml cannot be read: no such file",
        "opencode.json cannot be read: no such file",
      ],
    ]);
  });

  test("a step thinking that is not a variant id refuses the flow file", async () => {
    const s = studio();
    await s.signIn("ana");
    withShapeSession(s, { thinking: "High Effort" });
    const flows = (await s.call("GET", "/flows", "ana")).body;
    expect(JSON.stringify(flows)).toContain("session.thinking");
    expect(
      (await s.call("POST", "/flow-runs", "ana", { flow: "idea" })).status,
    ).not.toBe(201);
  });

  test("the round goes out once the workspace is fixed and a person asks again", async () => {
    const { s, step } = await roundSession((s) => {
      s.workspace.files.models = { unreadable: "no such file" };
    });
    expect(step.step).toMatchObject({ state: "failed" });
    s.workspace.files.models = {
      parsed: {
        version: 1,
        default: { model: "openrouter/a" },
        fallback: { model: "opencode-go/b" },
      },
    };
    const flowRun = (
      s.committed().facts.find((f) => f.type === "round.failed") as {
        flowRun: string;
      }
    ).flowRun;
    expect(
      (await s.call("POST", `/flow-runs/${flowRun}/steps/shape/retry`, "ana"))
        .body,
    ).toEqual({ state: "writing" });
    expect(s.work()).toHaveLength(1);
  });
});

describe("what ran, in the step's answer", () => {
  test("current and each history entry give the result's ran, null when the result says nothing, and no hash", async () => {
    const { s } = await roundSession(() => {});
    const flowRun = s.committed().facts[0]?.flowRun as string;
    const shape = `/flow-runs/${flowRun}/steps/shape`;
    const ran = {
      model: "opencode-go/claude-haiku-5-5",
      thinking: "low",
      fallback: "usage-limit",
    };
    await s.endItem(s.work()[0]?.event.id as string, {
      kind: "completed",
      files: { "fields.json": shapedFields() },
      ran,
    });
    expect((await s.call("GET", shape, "ana")).body.current).toMatchObject({
      number: 1,
      ran,
    });
    await s.call("POST", `${shape}/reactions`, "ana", {
      version: 1,
      reaction: "request-revision",
    });
    await s.endItem(s.work()[1]?.event.id as string, {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    const two = (await s.call("GET", shape, "ana")).body;
    expect(two.current).toMatchObject({ number: 2, ran: null });
    expect(two.history).toMatchObject([{ number: 1, ran }]);
    const describe = (
      await s.call("GET", `/flow-runs/${flowRun}/steps/describe`, "ana")
    ).body;
    expect(describe.history).toMatchObject([
      { number: 1, ran: null },
      { number: 2, ran: null },
    ]);
    expect(JSON.stringify(s.answers)).not.toContain("sha256:");
  });
});
