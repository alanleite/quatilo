// runStep end to end on the fakes: the happy path (US2), subagents' evidence
// and usage (US3), the failure paths (US4) and --keep (US7).
import { describe, expect, test } from "bun:test";
import { opencodePort } from "../../src/domain/container-spec.ts";
import type { RunEvent } from "../../src/domain/events.ts";

type EventType = RunEvent["type"];

import type { ContentStore } from "../../src/ports.ts";
import {
  type Harness,
  harness,
  hashOf,
  makeRequest,
  writesOutput,
} from "./harness.ts";

const happyEvents: readonly EventType[] = [
  "run.validated",
  "run.waiting-for-place",
  "run.place-taken",
  "run.prepared",
  "run.container-started",
  "run.instructions-sent",
  "run.evidence-stored",
  "run.container-removed",
  "run.output-collected",
  "run.finished",
];

/** Nothing of the run is left: no container, no folder, no place. */
const nothingLeft = async (h: Harness) => {
  expect(await h.containerGone()).toBe(true);
  expect(h.folders.names()).toEqual([]);
  expect(h.folders.held()).toBe(0);
};

describe("runStep: one artifact step from a request to a result (US2)", () => {
  test.each(["start failure", "cancellation"] as const)(
    "cleans up a preview attempt after %s",
    async (end) => {
      const h = harness({
        config: { previewHost: "10.42.0.216" },
        request: makeRequest({ session: { preview: [3000] } }),
      });
      await h.run((ports) => ({
        ...ports,
        containers: {
          ...ports.containers,
          async start(spec) {
            const result = await ports.containers.start(spec);
            expect(spec.preview).toEqual({
              host: "10.42.0.216",
              ports: [3000],
            });
            expect(result.kind).toBe("started");
            if (end === "start failure")
              return {
                kind: "start-failed",
                reason: "preview environment unavailable",
              };
            h.cancel();
            return result;
          },
        },
      }));
      expect(h.result().diagnostic).toBe(
        end === "cancellation" ? "cancelled" : "container-failed",
      );
      expect(h.agent.sends()).toBe(0);
      await nothingLeft(h);
    },
  );

  test("uses the workspace image, and fails without pulling when it is missing", async () => {
    const request = makeRequest({
      session: { image: "company/session:local" },
    });
    const missing = harness({ request });
    const failed = await missing.run();
    expect(failed).toMatchObject({
      decision: { outcome: "failed", diagnostic: "image-missing" },
    });
    expect(missing.containers.started()).toEqual([]);

    const present = harness({ request });
    present.containers.addImage("company/session:local");
    await present.run();
    expect(present.containers.started()[0]?.image).toBe(
      "company/session:local",
    );
    expect(present.containers.started()[0]?.mounts).toContainEqual({
      source: present.config.credentialsFolder,
      target: "/run/secrets/ai-providers",
      readOnly: true,
    });
  });
  test("the happy path stores the files and the evidence, and leaves nothing", async () => {
    const h = harness();
    writesOutput(h);
    const end = await h.run();
    expect(end).toEqual({
      kind: "written",
      decision: { outcome: "succeeded", diagnostic: null },
    });
    expect(h.exit(end)).toBe(0);
    const result = h.result();
    expect(result).toEqual({
      runId: "run-7f3a",
      attempt: 1,
      outcome: "succeeded",
      diagnostic: null,
      output: {
        files: [
          { path: "images/flow.txt", hash: hashOf("flow\n"), size: 5 },
          { path: "spec.md", hash: hashOf("# Spec\n"), size: 7 },
        ],
      },
      usage: { inputTokens: 100, outputTokens: 10 },
      evidence: { messages: expect.stringMatching(/^sha256:[0-9a-f]{64}$/) },
      durationMs: expect.any(Number),
      ran: {
        model: "openrouter/anthropic/claude-haiku-5.5",
        thinking: null,
        fallback: null,
      },
    });
    expect(result.durationMs).toBeGreaterThan(0);
    // Every file's content is in the store under its hash.
    for (const file of result.output?.files ?? [])
      expect(h.store.names()).toContain(file.hash.slice("sha256:".length));
    const evidence = await h.evidence();
    expect(evidence.runId).toBe("run-7f3a");
    expect(evidence.sessions.map((s) => s.id)).toEqual([h.mainId()]);
    expect(evidence.unreadable).toEqual([]);
    expect(h.eventTypes()).toEqual(happyEvents);
    await nothingLeft(h);
  });

  test("every event carries an id, the time, the run id and the attempt", async () => {
    const h = harness();
    await h.run();
    const emitted = h.events.emitted();
    expect(new Set(emitted.map((e) => e.id)).size).toBe(emitted.length);
    for (const event of emitted) {
      expect(event.runId).toBe("run-7f3a");
      expect(event.attempt).toBe(1);
      expect(event.time).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }
    expect(h.eventsOf("run.finished")).toEqual([
      expect.objectContaining({ outcome: "succeeded", diagnostic: null }),
    ]);
  });

  test("starts one container with a new password, the context limit and the session ids it chose", async () => {
    const h = harness({
      request: makeRequest({ session: { contextLimit: 123456 } }),
    });
    await h.run();
    const [spec, ...more] = h.containers.started();
    expect(more).toEqual([]);
    expect(spec?.name).toBe("quatilo-run-run-7f3a-1");
    expect(spec?.image).toBe(h.config.image);
    expect(spec?.port).toBe(opencodePort);
    expect(spec?.mounts.find((m) => m.target === "/run/workspace")).toEqual({
      source: "/runs/run-7f3a-1/workspace",
      target: "/run/workspace",
      readOnly: true,
    });
    expect(spec?.env.OPENCODE_SERVER_PASSWORD).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.parse(spec?.env.OPENCODE_CONFIG_CONTENT ?? "null")).toEqual({
      provider: {
        openrouter: {
          models: {
            "anthropic/claude-haiku-5.5": { limit: { context: 123456 } },
          },
        },
      },
    });
    const [sent] = h.eventsOf("run.instructions-sent");
    expect(sent?.sessionId).toMatch(/^ses_[0-9a-f]{32}$/);
    expect(sent?.messageId).toMatch(/^msg_[0-9a-f]{32}$/);
    expect(sent?.sends).toBe(1);
    expect(h.agent.sends()).toBe(1);
  });

  test("a session that wrote no file still succeeds, with an empty list", async () => {
    const h = harness();
    const end = await h.run();
    expect(h.exit(end)).toBe(0);
    expect(h.result().output).toEqual({ files: [] });
  });

  test("output/fields.json is ignored: only output/files/ is returned (spec 005, FR-025)", async () => {
    const h = harness();
    writesOutput(h);
    h.onSnapshot((call) => {
      if (call === 1) h.plantFile("output/fields.json", '{"problem":"x"}');
    });
    await h.run();
    expect(h.result().outcome).toBe("succeeded");
    expect(h.result().output).toEqual({
      files: [
        { path: "images/flow.txt", hash: hashOf("flow\n"), size: 5 },
        { path: "spec.md", hash: hashOf("# Spec\n"), size: 7 },
      ],
    });
    expect(h.store.names()).not.toContain(
      hashOf('{"problem":"x"}').slice("sha256:".length),
    );
  });

  test("a file whose content the store already holds is listed and kept once", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 1) h.plantFile("output/files/copy.md", "# Brief\n");
    });
    const before = h.store.names().length;
    await h.run();
    expect(h.result().output?.files).toEqual([
      { path: "copy.md", hash: hashOf("# Brief\n"), size: 8 },
    ]);
    // Only the evidence document is new.
    expect(h.store.names().length).toBe(before + 1);
  });

  test("a file outside output/files/ is ignored", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 1) h.plantFile("output/notes.txt", "ignored");
    });
    await h.run();
    expect(h.result().output?.files).toEqual([]);
    expect(h.store.names()).not.toContain(hashOf("ignored").slice(7));
  });
});

describe("runStep: subagents (US3)", () => {
  test("a main session error with children running ends the wait, stops them, reads the evidence and gives session-error", async () => {
    const h = harness({ request: makeRequest({ session: { skill: "wait" } }) });
    h.onSnapshot((call) => {
      const main = h.mainId();
      if (call === 1) {
        h.agent.addSession("child-a", main, "busy", {
          usage: { inputTokens: 5, outputTokens: 1 },
        });
        h.agent.addSession("child-b", main, "busy", {
          usage: { inputTokens: 7, outputTokens: 2 },
        });
        h.agent.setRunningJobs(2);
      }
      if (call === 3) h.agent.failMain(main);
    });
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "session-error",
      output: null,
    });
    expect(h.agent.stops()).toBe(1);
    expect(h.eventsOf("run.stopping")).toEqual([
      expect.objectContaining({ reason: "session-error" }),
    ]);
    const evidence = await h.evidence();
    expect(evidence.sessions.map((s) => s.id).toSorted()).toEqual(
      [h.mainId(), "child-a", "child-b"].toSorted(),
    );
    await nothingLeft(h);
  });

  test("a child ending in error with the main finishing succeeds, and the child is in the evidence", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 1)
        h.agent.addSession("child-a", h.mainId(), "idle", {
          error: true,
          usage: { inputTokens: 0, outputTokens: 0 },
        });
    });
    await h.run();
    expect(h.result().outcome).toBe("succeeded");
    const evidence = await h.evidence();
    expect(evidence.sessions.find((s) => s.id === "child-a")).toMatchObject({
      parentId: h.mainId(),
      usage: null,
    });
    // A failed session with zero tokens did not report its usage.
    expect(h.result().usage).toBeNull();
  });

  test("evidence and usage cover three sessions", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call !== 1) return;
      const main = h.mainId();
      h.agent.addSession("child-a", main, "idle", {
        agent: "child-a",
        model: "opencode-go/glm-5.3-flash",
        usage: { inputTokens: 50, outputTokens: 5 },
      });
      h.agent.addSession("child-b", main, "idle", {
        agent: "child-b",
        model: "openrouter/openai/gpt-4.1-nano",
        usage: { inputTokens: 30, outputTokens: 3 },
      });
    });
    await h.run();
    expect(h.result().usage).toEqual({ inputTokens: 180, outputTokens: 18 });
    const evidence = await h.evidence();
    expect(evidence.sessions).toHaveLength(3);
    expect(evidence.sessions.find((s) => s.id === "child-b")).toMatchObject({
      parentId: h.mainId(),
      agent: "child-b",
      model: "openrouter/openai/gpt-4.1-nano",
      usage: { inputTokens: 30, outputTokens: 3 },
    });
    expect(h.eventsOf("run.evidence-stored")).toEqual([
      expect.objectContaining({ sessions: 3, unreadable: 0 }),
    ]);
  });

  test("one unreadable child is listed as unreadable and makes the usage null", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call !== 1) return;
      h.agent.addSession("child-a", h.mainId(), "idle", {
        usage: { inputTokens: 50, outputTokens: 5 },
      });
      h.agent.unreadable("child-a");
    });
    await h.run();
    expect(h.result().outcome).toBe("succeeded");
    expect(h.result().usage).toBeNull();
    const evidence = await h.evidence();
    expect(evidence.sessions.map((s) => s.id)).toEqual([h.mainId()]);
    expect(evidence.unreadable).toEqual(["child-a"]);
  });
});

/** A store whose writes fail from the `from`-th write on. */
const failingWrites = (store: ContentStore, from: number): ContentStore => {
  let writes = 0;
  return {
    read: store.read,
    write: async (bytes) => {
      writes += 1;
      return writes >= from
        ? { kind: "failed", reason: "disk full" }
        : store.write(bytes);
    },
  };
};

describe("runStep: every failure gets one diagnostic (US4)", () => {
  test("a main session error gives session-error", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 1) h.agent.failMain(h.mainId());
    });
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "session-error",
      output: null,
    });
    await nothingLeft(h);
  });

  test("OpenCode unanswering past the unreachable grace is lost with session-unreachable", async () => {
    const h = harness({
      request: makeRequest({ session: { skill: "wait" } }),
      config: { unreachableGraceSeconds: 30 },
    });
    let downAt = 0;
    h.onSnapshot((call) => {
      if (call === 2) {
        h.agent.unreachable(true);
        downAt = h.clock.clock.now().epochMs;
      }
    });
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "lost",
      diagnostic: "session-unreachable",
      output: null,
      evidence: null,
      usage: null,
    });
    // The grace counts from the last answer, one poll before OpenCode went down.
    const lastAnswer = downAt - 1000;
    expect((h.snapshotTimes().at(-1) ?? 0) - lastAnswer).toBeGreaterThan(
      30_000,
    );
    await nothingLeft(h);
  });

  test("OpenCode unanswering for less than the grace changes nothing", async () => {
    const h = harness({ config: { unreachableGraceSeconds: 30 } });
    h.onSnapshot((call) => {
      if (call === 1) h.agent.unreachable(true);
      if (call === 20) h.agent.unreachable(false);
    });
    await h.run();
    expect(h.result().outcome).toBe("succeeded");
  });

  test("an output with a link gives output-invalid and stores nothing from the output", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call !== 1) return;
      h.plantFile("output/files/spec.md", "# Spec\n");
      h.folders.plant(h.name, "output/files/outside.json", { kind: "link" });
    });
    const before = h.store.names().length;
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "output-invalid",
      output: null,
    });
    expect(h.store.names()).not.toContain(hashOf("# Spec\n").slice(7));
    // Only the evidence was stored.
    expect(h.store.names().length).toBe(before + 1);
    await nothingLeft(h);
  });

  test("a store write failure for the output gives runner-failed", async () => {
    const h = harness();
    writesOutput(h);
    // The first write is the evidence, the second the first output file.
    await h.run((p) => ({
      ...p,
      contentStore: failingWrites(p.contentStore, 2),
    }));
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "runner-failed",
      output: null,
    });
    expect(h.result().evidence).not.toBeNull();
    await nothingLeft(h);
  });

  test("a store write failure for the evidence gives runner-failed with no evidence", async () => {
    const h = harness();
    await h.run((p) => ({
      ...p,
      contentStore: failingWrites(p.contentStore, 1),
    }));
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "runner-failed",
      evidence: null,
      usage: { inputTokens: 100, outputTokens: 10 },
    });
    await nothingLeft(h);
  });

  test("a store read failure gives runner-failed before any container", async () => {
    const h = harness();
    h.store.fail();
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "runner-failed",
    });
    expect(h.containers.started()).toEqual([]);
    await nothingLeft(h);
  });

  test("an output listing failure gives runner-failed", async () => {
    const h = harness();
    h.onSnapshot((call) => {
      if (call === 1) h.folders.fail("list");
    });
    await h.run();
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "runner-failed",
    });
    await nothingLeft(h);
  });

  test("an output read failure gives runner-failed", async () => {
    const h = harness();
    writesOutput(h);
    h.onSnapshot((call) => {
      if (call === 1) h.folders.fail("read");
    });
    await h.run();
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "runner-failed",
    });
    await nothingLeft(h);
  });

  test("a run folder that cannot be written gives runner-failed before any container", async () => {
    const h = harness();
    h.folders.fail("create");
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "runner-failed",
    });
    expect(h.containers.started()).toEqual([]);
    expect(h.folders.held()).toBe(0);
  });

  test("a workspace that cannot be copied starts no container", async () => {
    const h = harness();
    h.folders.fail("copy-workspace");
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "runner-failed",
    });
    expect(h.containers.started()).toEqual([]);
    await nothingLeft(h);
  });

  test("a result that cannot be written exits 3, with the container and the folder still removed", async () => {
    const h = harness({ failResultWrite: true });
    writesOutput(h);
    const end = await h.run();
    expect(end).toEqual({
      kind: "not-written",
      reason: "the result cannot be written",
    });
    expect(h.exit(end)).toBe(3);
    expect(h.work.resultText()).toBeNull();
    await nothingLeft(h);
  });
});

describe("runStep: a defect inside a run (spec 005, review finding 1)", () => {
  test("an error thrown by a port mid-run still writes a runner-failed result and leaves nothing", async () => {
    const h = harness();
    writesOutput(h);
    const end = await h.run((ports) => ({
      ...ports,
      agentSession: {
        ...ports.agentSession,
        snapshot: () => Promise.reject(new Error("a defect")),
      },
    }));
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "runner-failed",
      output: null,
    });
    await nothingLeft(h);
  });
});

describe("runStep: a result file someone else wrote (spec 005, review finding 4)", () => {
  test("a result that already exists when the run ends exits 3 and leaves nothing", async () => {
    const h = harness();
    writesOutput(h);
    const end = await h.run((ports) => ({
      ...ports,
      workSource: {
        ...ports.workSource,
        finish: async () => ({ kind: "exists" }),
      },
    }));
    expect(end).toEqual({
      kind: "not-written",
      reason: "the result file already exists",
    });
    expect(h.exit(end)).toBe(3);
    await nothingLeft(h);
  });
});

describe("runStep: keep the run folder (US7)", () => {
  const scenarios = [
    { label: "a succeeded run", fail: false },
    { label: "a failed run", fail: true },
  ];
  for (const { label, fail } of scenarios)
    test(`${label}: the same result with and without keep, the folder kept only with it`, async () => {
      const make = (keep: boolean) => {
        const h = harness({ keep });
        writesOutput(h);
        if (fail)
          h.onSnapshot((call) => {
            if (call === 1) h.agent.failMain(h.mainId());
          });
        return h;
      };
      const kept = make(true);
      const deleted = make(false);
      const keptEnd = await kept.run();
      const deletedEnd = await deleted.run();
      expect(kept.result()).toEqual(deleted.result());
      expect(kept.result().outcome).toBe(fail ? "failed" : "succeeded");
      expect(keptEnd).toMatchObject({
        kind: "written",
        kept: "/runs/run-7f3a-1",
      });
      expect(deletedEnd).not.toHaveProperty("kept");
      expect(kept.folders.names()).toEqual(["run-7f3a-1"]);
      expect(kept.folders.fileText(kept.name, "input/input.json")).toBe(
        JSON.stringify({ comment: "Keep the first release small." }),
      );
      expect(deleted.folders.names()).toEqual([]);
      expect(kept.eventsOf("run.kept")).toEqual([
        expect.objectContaining({ path: "/runs/run-7f3a-1" }),
      ]);
      expect(deleted.eventsOf("run.kept")).toEqual([]);
      expect(kept.eventTypes().slice(-2)).toEqual(["run.kept", "run.finished"]);
      expect(await kept.containerGone()).toBe(true);
      expect(kept.folders.held()).toBe(0);
    });
});
