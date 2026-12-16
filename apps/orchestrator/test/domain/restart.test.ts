// The pure decisions of running an execution again
// (specs/036-rerun-execution).
import { describe, expect, test } from "bun:test";
import type { ArtifactFact } from "../../src/domain/approval.ts";
import { firstPrepare, restartRun } from "../../src/domain/decisions.ts";
import {
  notesOf,
  type RestartRequest,
  requestOf,
  restartRefusal,
} from "../../src/domain/restart.ts";
import type { ExecutionRun } from "../../src/domain/run.ts";
import { context, started } from "../../src/testing/fixtures.ts";

const ended = (): ExecutionRun => ({
  ...started("art-1").run,
  state: "cancelled",
});

const request = (patch: Partial<RestartRequest> = {}): RestartRequest => ({
  fact: "f-1",
  artifact: "art-1",
  executionRun: ended().id,
  execution: "implement",
  mode: "from-scratch",
  person: "caio",
  roles: ["engineering"],
  note: null,
  ...patch,
});

describe("restartRefusal", () => {
  const run = ended();
  const execution = run.execution;
  test("a valid request by a person with a named role is allowed", () => {
    expect(restartRefusal(request(), run, execution, null)).toBeNull();
  });
  test("each reason to start nothing is named", () => {
    expect(
      restartRefusal(request({ mode: "continue" }), run, execution, null),
    ).toContain("not available yet");
    expect(restartRefusal(request(), null, execution, null)).toContain(
      "has no execution run",
    );
    expect(
      restartRefusal(request({ artifact: "art-2" }), run, execution, null),
    ).toContain("has no execution run");
    expect(
      restartRefusal(request({ execution: "other" }), run, execution, null),
    ).toContain("not other");
    expect(restartRefusal(request(), run, undefined, null)).toContain(
      "missing or invalid",
    );
    expect(
      restartRefusal(request({ roles: ["product"] }), run, execution, null),
    ).toContain("holds none of the roles");
    expect(restartRefusal(request(), run, execution, "run-2")).toContain(
      "going or stopped",
    );
  });
});

describe("requestOf", () => {
  const fact = {
    id: "f-1",
    artifact: "art-1",
    actor: { kind: "person", id: "caio" },
    payload: {
      executionRun: "r-1",
      execution: "implement",
      mode: "from-scratch",
      note: "n",
      roles: ["engineering"],
    },
  };
  test("reads the person and the payload", () => {
    expect(requestOf(fact)).toMatchObject({ person: "caio", note: "n" });
  });
  test("a component actor or a malformed payload is unreadable", () => {
    expect(
      requestOf({ ...fact, actor: { kind: "component", id: "studio" } }),
    ).toHaveProperty("unreadable");
    expect(
      requestOf({ ...fact, payload: { ...fact.payload, roles: "x" } }),
    ).toHaveProperty("unreadable");
  });
});

test("notesOf keeps every request's note in fact order, skipping none-notes and other facts", () => {
  const fact = (
    order: number,
    type: string,
    note: string | null,
    by = "caio",
  ): ArtifactFact => ({
    id: `fact-${order}`,
    order,
    type,
    flowRun: null,
    actorKind: "person",
    actorId: by,
    payload: { note },
  });
  expect(
    notesOf([
      fact(3, "execution-run.restart-requested", "second", "dora"),
      fact(1, "execution-run.restart-requested", "first"),
      fact(2, "execution-run.restart-requested", null),
      fact(4, "version.approved", "not a note"),
    ]),
  ).toEqual([
    { by: "caio", text: "first" },
    { by: "dora", text: "second" },
  ]);
});

test("restartRun gives a new id and leaves the run it names unchanged; only its first session start is from scratch", () => {
  const source = ended();
  const copy = structuredClone(source);
  const d = restartRun(
    source,
    {
      execution: source.execution,
      person: "caio",
      fact: "f-9",
      notes: [{ by: "caio", text: "n" }],
    },
    context(undefined, 2000),
  );
  expect(source).toEqual(copy);
  expect(d.run.id).not.toBe(source.id);
  expect(d.run.cause).toEqual({
    kind: "restart",
    executionRun: source.id,
    by: "caio",
    fact: "f-9",
  });
  expect(firstPrepare(d.run)).toBe("from-scratch");
  expect(firstPrepare(source)).toBe("continue");
  expect(
    firstPrepare({
      ...d.run,
      starts: [
        {
          step: "implement",
          start: 1,
          workItem: "w-1",
          prepare: "from-scratch",
          startedAt: "t",
          endedAt: null,
          outcome: null,
          reason: null,
          need: null,
        },
      ],
    }),
  ).toBe("continue");
  // A listener's run on a flow run a reopening started (specs/110-reopen-step).
  expect(firstPrepare({ ...source, starts: [] }, true)).toBe("from-scratch");
  expect(firstPrepare({ ...source, starts: [] }, false)).toBe("continue");
});
