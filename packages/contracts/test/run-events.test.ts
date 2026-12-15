// The Runner's facts (spec 005, FR-015, FR-018): each validates with the
// Runner as producer and a component as actor, citing the work item.
import { describe, expect, test } from "bun:test";
import { createRegistry } from "../src/domain/registry";
import { runEventTypes } from "../src/domain/types/run-events";
import { validateEventForWrite } from "../src/index";

const hash = `sha256:${"a".repeat(64)}`;
const itemId = "6f1c2a7e-8d34-4b51-9a0e-2c7d9e1f4b38";

const details: Record<string, Record<string, unknown>> = {
  "run.validated": {},
  "run.refused": { problems: ["the skill x is not in the workspace"] },
  "run.waiting-for-place": {},
  "run.place-taken": { place: 0 },
  "run.prepared": { files: 2 },
  "run.container-started": { container: "quatilo-run-x-1" },
  "run.instructions-sent": { sessionId: "ses_1", messageId: "msg_1", sends: 1 },
  "run.permission-refused": {
    kind: "question",
    sessionId: "ses_1",
    requestId: "req_1",
    refused: true,
  },
  "run.stopping": { reason: "provider-failed" },
  "run.model-fallback": {
    from: { model: "opencode-go/glm-5.4", thinking: "high" },
    to: { model: "openrouter/anthropic/claude-haiku-5.5", thinking: null },
    reason: "usage-limit",
    error: { type: "provider.quota", status: 429, message: "limit" },
  },
  "run.evidence-stored": { evidence: hash, sessions: 3, unreadable: 0 },
  "run.container-removed": { container: "quatilo-run-x-1", gone: true },
  "run.output-collected": { files: 2 },
  "run.folder-left": { folder: "/runs/x-1" },
  "run.repositories-prepared": { repositories: 3, conflicted: 1 },
  "run.repository-pushed": {
    service: "checkout-web",
    branch: "quatilo/art-7f3a",
    commit: "a".repeat(40),
  },
  "run.repository-failed": {
    service: "checkout-web",
    phase: "push",
    reason: "the remote refused the push: its branch moved",
  },
  "run.pull-request-ready": {
    service: "checkout-web",
    number: 12,
    url: "https://github.com/example/checkout-web/pull/12",
    opened: true,
  },
  "run.finished": { outcome: "failed", diagnostic: "request-invalid" },
  "run.attempt-ended": {
    ending: "result",
    result: {
      runId: itemId,
      attempt: 1,
      outcome: "succeeded",
      diagnostic: null,
      output: { files: [{ path: "spec.md", hash, size: 3 }] },
      usage: { inputTokens: 1, outputTokens: 1 },
      evidence: { messages: hash },
      durationMs: 10,
    },
    item: "completed",
    attempts: [{ attempt: 1, ending: "completed", diagnostic: null }],
  },
};

const fact = (type: string) => ({
  id: crypto.randomUUID(),
  type,
  version: 1,
  time: "2026-12-07T12:00:00Z",
  producer: "runner",
  actor: { kind: "component", id: "runner" },
  flowRun: "flow-run-7",
  causedBy: itemId,
  payload: { runId: itemId, attempt: 1, ...details[type] },
});

describe("Runner facts", () => {
  test("every type has a sample, and the registry accepts them", () => {
    expect(runEventTypes.map((t): string => t.type).toSorted()).toEqual(
      Object.keys(details).toSorted(),
    );
    expect(() => createRegistry(runEventTypes)).not.toThrow();
  });

  test.each(Object.keys(details).map((t) => [t]))("%s validates", (type) => {
    expect(validateEventForWrite(fact(type))).toMatchObject({ ok: true });
  });

  test("a Runner fact from another producer, or without the work item, is refused", () => {
    expect(
      validateEventForWrite({ ...fact("run.validated"), producer: "studio" })
        .ok,
    ).toBe(false);
    const { causedBy: _, ...uncited } = fact("run.validated");
    expect(validateEventForWrite(uncited).ok).toBe(false);
  });

  test("a type that lists an owner twice, or none, is refused by the registry", () => {
    const [first] = runEventTypes;
    expect(() =>
      createRegistry([{ ...first, owners: ["runner", "runner"] }]),
    ).toThrow(/owners/);
    expect(() => createRegistry([{ ...first, owners: [] as never }])).toThrow(
      /owners/,
    );
  });
});
