import { describe, expect, test } from "bun:test";
import { studioFactTypes } from "../src/domain/types/studio-facts";
import { eventTypes, type Refusal, readEvent } from "../src/index";
import {
  ids,
  type RawEvent,
  sessionRunRead,
  versionApprovedRead,
  without,
} from "./fixtures";

function refusalOf(input: unknown): Refusal {
  const result = readEvent(input);
  if (result.ok)
    throw new Error(`expected a refusal, got ${JSON.stringify(result.event)}`);
  return result.refusal;
}

function paths(refusal: Refusal): string[] {
  return refusal.issues.map((issue) => issue.path);
}

function expectRefused(
  input: unknown,
  category: Refusal["category"],
  path: string,
): Refusal {
  const refusal = refusalOf(input);
  expect(refusal.category).toBe(category);
  expect(paths(refusal)).toContain(path);
  return refusal;
}

const runFactTypes = [
  "run.validated",
  "run.refused",
  "run.waiting-for-place",
  "run.place-taken",
  "run.prepared",
  "run.container-started",
  "run.instructions-sent",
  "run.permission-refused",
  "run.stopping",
  "run.model-fallback",
  "run.evidence-stored",
  "run.container-removed",
  "run.output-collected",
  "run.repositories-prepared",
  "run.repository-pushed",
  "run.repository-failed",
  "run.pull-request-ready",
  "run.folder-left",
  "run.finished",
  "run.attempt-ended",
];

const orchestratorFactNames = [
  "execution-run.started",
  "execution-step.started",
  "execution-step.ended",
  "execution-step.sent-back",
  "execution-review.wait-changed",
  "pull-request.branch-updated",
  "pull-request.merged",
  "pull-request.closed-outside",
  "pull-request.closed",
  "execution-run.cancelled",
  "execution-run.stopped",
  "execution-run.resolved",
  "execution-run.resolution-rejected",
  "execution-rollout.wait-changed",
  "execution-run.finished",
  "launch.admission-requested",
  "launch.comparison-recorded",
  "launch.progress-changed",
  "launch.protection-checked",
  "launch.effect-recorded",
  "launch.decision-answered",
  "launch.started",
  "launch.action-requested",
  "launch.action-observed",
  "launch.observed",
  "launch.decision-made",
  "launch.person-requested",
  "launch.finished",
];

describe("valid events (US1 scenarios 1 and 2)", () => {
  test("approvals keep their exact considered content selection", () => {
    const original = versionApprovedRead();
    const input = {
      ...original,
      payload: {
        ...(original.payload as Record<string, unknown>),
        selection: { revision: 2, hashes: [`sha256:${"a".repeat(64)}`] },
      },
    };
    expect(readEvent(input).ok).toBe(true);
    expect(
      readEvent({
        ...input,
        payload: {
          ...input.payload,
          selection: { revision: 2, hashes: ["bad"] },
        },
      }).ok,
    ).toBe(false);
  });

  test("step.finished accepts old facts and the selected true marker only", () => {
    const approved = versionApprovedRead();
    const fact = {
      ...approved,
      type: "step.finished",
      payload: { step: "plan", number: 3 },
    };
    expect(readEvent(fact).ok).toBe(true);
    expect(
      readEvent({ ...fact, payload: { ...fact.payload, rollout: true } }).ok,
    ).toBe(true);
    expect(
      readEvent({ ...fact, payload: { ...fact.payload, rollout: false } }).ok,
    ).toBe(false);
  });
  test("version.approved v1 is accepted and returned as read", () => {
    const input = versionApprovedRead();
    const result = readEvent(input);
    expect(result as unknown).toEqual({ ok: true, event: input });
    if (!result.ok) return;
    const approved = result.event;
    if (approved.type !== "version.approved")
      throw new Error("expected version.approved");
    expect(approved.actor.kind).toBe("person");
    expect(approved.artifactVersion).toBe("flow-run-7/plan/3");
  });

  test("session.run v1 is accepted as a work item", () => {
    const input = sessionRunRead();
    const result = readEvent(input);
    expect(result as unknown).toEqual({ ok: true, event: input });
    if (!result.ok || result.event.type !== "session.run")
      throw new Error("expected session.run");
    expect(result.event.payload.session.instructions).toBe(
      "Implement the approved plan.",
    );
    const type = eventTypes.find((entry) => entry.type === "session.run");
    expect(type?.kind).toBe("work");
  });

  test("optional envelope fields may be absent when the type does not require them", () => {
    const input = without(sessionRunRead(), "causedBy");
    expect(readEvent(input).ok).toBe(true);
  });

  test("a version of 1.0 in JSON is the integer 1", () => {
    const input = JSON.parse(
      JSON.stringify(versionApprovedRead()).replace(
        '"version":1',
        '"version":1.0',
      ),
    );
    expect(readEvent(input).ok).toBe(true);
  });

  test("the production types and their owners (SC-006; spec 005, FR-001, FR-018)", () => {
    expect(
      eventTypes.map(({ type, kind, owners, currentVersion, versions }) => ({
        type,
        kind,
        owners,
        currentVersion,
        versions,
      })),
    ).toEqual([
      ...studioFactTypes.map(({ type }) => ({
        type,
        kind: "fact" as const,
        owners: ["studio" as const],
        currentVersion: 1,
        versions: [1],
      })),
      {
        type: "session.run",
        kind: "work",
        owners: ["studio", "orchestrator"],
        currentVersion: 1,
        versions: [1],
      },
      ...runFactTypes.map((type) => ({
        type,
        kind: "fact" as const,
        owners: ["runner" as const],
        currentVersion: 1,
        versions: [1],
      })),
      ...orchestratorFactNames.map((type) => ({
        type,
        kind: "fact" as const,
        owners: ["orchestrator" as const],
        currentVersion: 1,
        versions: [1],
      })),
    ]);
  });
});

describe("unknown type (US1 scenario 3)", () => {
  for (const type of [
    "plan.rejected",
    "Plan.Approved",
    "version.approved ",
    "constructor",
    "__proto__",
    "toString",
  ]) {
    test(`${JSON.stringify(type)} is an unknown type`, () => {
      const refusal = expectRefused(
        { ...versionApprovedRead(), type },
        "unknown-type",
        "type",
      );
      expect(refusal.type).toBe(type);
      expect(refusal.id).toBe(ids.versionApproved);
      expect(refusal.version).toBe(1);
    });
  }
});

describe("unknown version (US1 scenario 4)", () => {
  for (const version of [2, 99]) {
    test(`version.approved version ${version} is an unknown version`, () => {
      const refusal = expectRefused(
        { ...versionApprovedRead(), version },
        "unknown-version",
        "version",
      );
      expect(refusal).toMatchObject({
        type: "version.approved",
        version,
        id: ids.versionApproved,
      });
    });
  }
});

describe("malformed version (US1 scenario 5)", () => {
  for (const version of [0, -1, 1.5, "1", null]) {
    test(`version ${JSON.stringify(version)} is an invalid envelope`, () => {
      const refusal = expectRefused(
        { ...versionApprovedRead(), version },
        "invalid-envelope",
        "version",
      );
      expect(refusal.type).toBe("version.approved");
      if (typeof version === "number" && Number.isInteger(version))
        expect(refusal.version).toBe(version);
      else expect(refusal.version).toBeUndefined();
    });
  }
});

describe("invalid envelope (US1 scenario 6, FR-005)", () => {
  for (const field of ["id", "time", "producer", "actor"]) {
    test(`a missing ${field} is refused`, () => {
      expectRefused(
        without(versionApprovedRead(), field),
        "invalid-envelope",
        field,
      );
    });
  }

  test("a missing type is an invalid envelope, not an unknown type", () => {
    const refusal = expectRefused(
      without(versionApprovedRead(), "type"),
      "invalid-envelope",
      "type",
    );
    expect(refusal.type).toBeUndefined();
  });

  test("a missing version is an invalid envelope", () => {
    expectRefused(
      without(versionApprovedRead(), "version"),
      "invalid-envelope",
      "version",
    );
  });

  test("an actor kind outside the closed set is refused", () => {
    const input = sessionRunRead();
    input.actor = { kind: "robot", id: "r2" };
    expectRefused(input, "invalid-envelope", "actor.kind");
  });

  test("an extra actor key is refused", () => {
    const input = sessionRunRead();
    input.actor = { kind: "component", id: "orchestrator", name: "x" };
    expectRefused(input, "invalid-envelope", "actor.name");
  });

  test("a producer outside the closed set is refused", () => {
    expectRefused(
      { ...sessionRunRead(), producer: "scheduler" },
      "invalid-envelope",
      "producer",
    );
  });

  test("an id that is not a UUID is refused", () => {
    const refusal = expectRefused(
      { ...versionApprovedRead(), id: "event-1" },
      "invalid-envelope",
      "id",
    );
    expect(refusal.id).toBe("event-1");
  });

  test("a causedBy that is not a UUID is refused", () => {
    expectRefused(
      { ...sessionRunRead(), causedBy: "version-approved" },
      "invalid-envelope",
      "causedBy",
    );
  });

  for (const time of [
    "2026-12-03T12:00:00",
    "2026-02-30T12:00:00Z",
    "yesterday",
  ]) {
    test(`time ${JSON.stringify(time)} is refused`, () => {
      expectRefused(
        { ...versionApprovedRead(), time },
        "invalid-envelope",
        "time",
      );
    });
  }

  test("an extra top-level key is refused", () => {
    expectRefused(
      { ...versionApprovedRead(), source: "import" },
      "invalid-envelope",
      "source",
    );
  });

  for (const [name, input] of [
    ["null", null],
    ["undefined", undefined],
    ["an array", [versionApprovedRead()]],
    ["a number", 42],
    ["a string", JSON.stringify(versionApprovedRead())],
  ] as const) {
    test(`${name} as the whole input is refused without throwing`, () => {
      const refusal = expectRefused(input, "invalid-envelope", "");
      expect(refusal.type).toBeUndefined();
    });
  }

  for (const field of ["artifact", "artifactVersion"]) {
    test(`version.approved without ${field} is refused`, () => {
      expectRefused(
        without(versionApprovedRead(), field),
        "invalid-envelope",
        field,
      );
    });
  }

  test("session.run without flowRun is refused", () => {
    expectRefused(
      without(sessionRunRead(), "flowRun"),
      "invalid-envelope",
      "flowRun",
    );
  });

  test("an empty optional field is refused", () => {
    expectRefused(
      { ...sessionRunRead(), artifact: "" },
      "invalid-envelope",
      "artifact",
    );
  });
});

describe("invalid payload (US1 scenario 7)", () => {
  function withPayload(payload: unknown): RawEvent {
    return { ...sessionRunRead(), payload };
  }

  const valid = () => sessionRunRead().payload as Record<string, unknown>;

  test("a missing session is refused", () => {
    expectRefused(withPayload({}), "invalid-payload", "payload.session");
  });

  test("empty instructions are refused", () => {
    const payload = valid();
    expectRefused(
      withPayload({
        ...payload,
        session: { ...(payload.session as object), instructions: "" },
      }),
      "invalid-payload",
      "payload.session.instructions",
    );
  });

  test("session.run preserves preview declarations and refuses invalid ports", () => {
    const base = valid();
    const preview = [3000, 5173];
    const payload = (ports: number[]) =>
      withPayload({
        ...base,
        session: { ...(base.session as object), preview: ports },
      });
    expect(readEvent(payload(preview))).toMatchObject({
      ok: true,
      event: { payload: { session: { preview } } },
    });
    expectRefused(
      payload([4096]),
      "invalid-payload",
      "payload.session.preview.0",
    );
    expectRefused(
      payload([3000, 3000]),
      "invalid-payload",
      "payload.session.preview",
    );
  });

  test("runId and attempt are not part of the payload (spec 005, FR-001)", () => {
    expectRefused(
      withPayload({ ...valid(), runId: "run-1" }),
      "invalid-payload",
      "payload.runId",
    );
  });

  test("a hash that is not sha256 is refused", () => {
    expectRefused(
      withPayload({
        ...valid(),
        versions: [
          { name: "a", version: 1, files: [{ path: "a.md", hash: "md5:x" }] },
        ],
      }),
      "invalid-payload",
      "payload.versions.0.files.0.hash",
    );
  });

  test("a payload field the schema does not define is refused", () => {
    expectRefused(
      { ...versionApprovedRead(), payload: { comment: "ok" } },
      "invalid-payload",
      "payload.comment",
    );
  });

  test("a missing payload is an invalid payload", () => {
    const refusal = expectRefused(
      without(sessionRunRead(), "payload"),
      "invalid-payload",
      "payload",
    );
    expect(refusal).toMatchObject({
      id: ids.sessionRun,
      type: "session.run",
      version: 1,
    });
  });

  for (const [name, payload] of [
    ["null", null],
    ["an array", []],
    ["a string", "Implement the plan."],
  ] as const) {
    test(`a payload that is ${name} is an invalid payload`, () => {
      expectRefused(withPayload(payload), "invalid-payload", "payload");
    });
  }
});

describe("owners (US1 scenario 8; spec 005, FR-001)", () => {
  test("session.run is accepted from either of its owners, Studio and the Orchestrator", () => {
    for (const producer of ["studio", "orchestrator"])
      expect(readEvent({ ...sessionRunRead(), producer }).ok).toBe(true);
  });

  test("session.run produced by the Runner is refused", () => {
    expectRefused(
      { ...sessionRunRead(), producer: "runner" },
      "invalid-envelope",
      "producer",
    );
  });

  test("version.approved produced by the Orchestrator is refused", () => {
    expectRefused(
      { ...versionApprovedRead(), producer: "orchestrator" },
      "invalid-envelope",
      "producer",
    );
  });
});

describe("approver (US1 scenario 9)", () => {
  for (const kind of ["component", "agent-session"]) {
    test(`version.approved with a ${kind} actor is refused`, () => {
      const input = versionApprovedRead();
      input.actor = { kind, id: "someone" };
      expectRefused(input, "invalid-envelope", "actor.kind");
    });
  }

  test("session.run accepts every actor kind", () => {
    for (const kind of ["person", "component", "agent-session"]) {
      const input = sessionRunRead();
      input.actor = { kind, id: "someone" };
      expect(readEvent(input).ok).toBe(true);
    }
  });
});

describe("order on read (US1 scenario 10)", () => {
  test("a missing order is refused", () => {
    expectRefused(
      without(versionApprovedRead(), "order"),
      "invalid-envelope",
      "order",
    );
  });

  for (const order of [0, -3, 1.5, "10", Number.MAX_SAFE_INTEGER + 2]) {
    test(`order ${JSON.stringify(order)} is refused`, () => {
      expectRefused(
        { ...versionApprovedRead(), order },
        "invalid-envelope",
        "order",
      );
    });
  }
});
