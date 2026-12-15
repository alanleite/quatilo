import { describe, expect, test } from "bun:test";
import { runDiagnostics as diagnostics } from "@quatilo/contracts";
import {
  initialObservation,
  type Observation,
  type ObservationField,
  observationFields,
  observe,
} from "../../src/domain/observation.ts";
import { decideOutcome, retries } from "../../src/domain/outcome.ts";

/** Every phase at its good value, recorded in order. */
const good = (): Observation =>
  [
    ["contentCheck", "ok"],
    ["folderWrite", "ok"],
    ["repositories", "notNeeded"],
    ["image", "present"],
    ["containerStart", "started"],
    ["ready", "ready"],
    ["send", "sent"],
    ["end", "finished"],
    ["lastSnapshot", "finished"],
    ["stop", "notNeeded"],
    ["evidence", "stored"],
    ["removal", "gone"],
    ["output", "collected"],
    ["publish", "notNeeded"],
  ].reduce(
    (o, [field, value]) =>
      observe(o, field as ObservationField, value as never),
    initialObservation(),
  );

const set = <F extends ObservationField>(
  o: Observation,
  field: F,
  value: Observation[F],
) => observe(o, field, value);

type Row = readonly [ObservationField, string, string, string];

/** The table of data-model.md Outcome: field, value, outcome, diagnostic. */
const rows: readonly Row[] = [
  ["contentCheck", "missing", "failed", "content-missing"],
  ["contentCheck", "mismatch", "failed", "content-mismatch"],
  ["folderWrite", "failed", "failed", "runner-failed"],
  ["contentCheck", "storeFailed", "failed", "runner-failed"],
  ["evidence", "storeFailed", "failed", "runner-failed"],
  ["output", "readFailed", "failed", "runner-failed"],
  ["output", "storeFailed", "failed", "runner-failed"],
  ["image", "missing", "failed", "image-missing"],
  ["image", "unknown", "failed", "container-failed"],
  ["containerStart", "failed", "failed", "container-failed"],
  ["ready", "never", "failed", "container-failed"],
  ["end", "containerExited", "failed", "container-failed"],
  ["end", "oomKilled", "failed", "out-of-memory"],
  ["end", "providerFailed", "failed", "provider-failed"],
  ["end", "integrationUnavailable", "failed", "integration-unavailable"],
  ["send", "unknown", "lost", "prompt-unconfirmed"],
  ["end", "unreachable", "lost", "session-unreachable"],
  ["end", "timeout", "failed", "timeout"],
  ["end", "error", "failed", "session-error"],
  ["output", "invalid", "failed", "output-invalid"],
  ["end", "cancelled", "interrupted", "cancelled"],
  ["removal", "notGone", "lost", "container-not-removed"],
  ["removal", "unknown", "lost", "container-not-removed"],
  ["repositories", "failed", "failed", "repository-failed"],
  ["publish", "invalid", "failed", "output-invalid"],
  ["publish", "moved", "failed", "branch-moved"],
  ["publish", "repositoryFailed", "failed", "repository-failed"],
  ["publish", "codeHostFailed", "failed", "code-host-failed"],
];

describe("decideOutcome", () => {
  test("succeeded with every phase good", () => {
    expect(decideOutcome(good())).toEqual({
      outcome: "succeeded",
      diagnostic: null,
    });
  });

  test("succeeded when the instructions were proven arrived after a failed send", () => {
    expect(decideOutcome(set(good(), "send", "arrived"))).toEqual({
      outcome: "succeeded",
      diagnostic: null,
    });
  });

  test("succeeded for a code run that prepared and published", () => {
    expect(
      decideOutcome(
        set(set(good(), "repositories", "prepared"), "publish", "published"),
      ),
    ).toEqual({ outcome: "succeeded", diagnostic: null });
  });

  test("a code run whose publishing was skipped never succeeds", () => {
    expect(decideOutcome(set(good(), "publish", "skipped")).outcome).not.toBe(
      "succeeded",
    );
  });

  test("succeeded when no session could be read for the evidence", () => {
    expect(decideOutcome(set(good(), "evidence", "unreadable")).outcome).toBe(
      "succeeded",
    );
  });

  test.each(rows)(
    "%s: %s alone gives %s with %s",
    (field, value, outcome, diagnostic) => {
      expect(decideOutcome(set(good(), field, value as never))).toEqual({
        outcome,
        diagnostic,
      } as never);
    },
  );

  test("every diagnostic of the closed list is reachable, except request-invalid, which serve decides before any run", () => {
    expect(new Set(rows.map((r) => r[3]))).toEqual(
      new Set(diagnostics.filter((d) => d !== "request-invalid")),
    );
  });

  test("evidence: storeFailed alone, everything else good, is runner-failed", () => {
    expect(decideOutcome(set(good(), "evidence", "storeFailed"))).toEqual({
      outcome: "failed",
      diagnostic: "runner-failed",
    });
  });

  test("image: unknown, when Docker does not answer, is container-failed", () => {
    expect(decideOutcome(set(good(), "image", "unknown"))).toEqual({
      outcome: "failed",
      diagnostic: "container-failed",
    });
  });

  test.each(observationFields.map((f) => [f]))(
    "%s as unknown never gives succeeded",
    (field) => {
      const decision = decideOutcome({ ...good(), [field]: "unknown" });
      expect(decision.outcome).not.toBe("succeeded");
      expect(["failed", "lost"]).toContain(decision.outcome);
      expect(decision.diagnostic).not.toBeNull();
    },
  );

  test("nothing observed at all is never succeeded", () => {
    expect(decideOutcome(initialObservation()).outcome).not.toBe("succeeded");
  });

  test.each([
    ["lastSnapshot", "notFinished"],
    ["stop", "stopped"],
    ["stop", "failed"],
    ["send", "notArrived"],
    ["output", "skipped"],
    ["removal", "notStarted"],
  ] as const)(
    "%s: %s with no failure recorded is never succeeded",
    (field, value) => {
      const decision = decideOutcome({ ...good(), [field]: value });
      expect(decision.outcome).not.toBe("succeeded");
    },
  );

  describe("precedence", () => {
    // Each row's failure recorded on top of an otherwise good run.
    const failures = rows.filter(([field]) => field !== "removal");

    test.each(
      failures.flatMap((first) =>
        failures
          .filter((second) => second[0] !== first[0])
          .map((second) => [first, second] as const),
      ),
    )("%p then %p", (first, second) => {
      const o = set(
        set(good(), first[0], first[1] as never),
        second[0],
        second[1] as never,
      );
      const expected =
        first[3] === "cancelled" || second[3] === "cancelled"
          ? "cancelled"
          : first[3];
      expect(decideOutcome(o).diagnostic).toBe(expected as never);
    });

    test.each(rows.filter(([field]) => field !== "removal"))(
      "container-not-removed comes before %s: %s",
      (field, value) => {
        const o = set(set(good(), field, value as never), "removal", "notGone");
        expect(decideOutcome(o)).toEqual({
          outcome: "lost",
          diagnostic: "container-not-removed",
        });
      },
    );

    test("container-not-removed after a timeout and after a cancel", () => {
      for (const end of ["timeout", "cancelled"] as const)
        expect(
          decideOutcome(set(set(good(), "end", end), "removal", "unknown"))
            .diagnostic,
        ).toBe("container-not-removed");
    });

    test("cancelled comes before an earlier failure", () => {
      const o = set(set(good(), "end", "timeout"), "end", "cancelled");
      expect(decideOutcome(o).diagnostic).toBe("cancelled");
      const p = set(set(good(), "contentCheck", "missing"), "end", "cancelled");
      expect(decideOutcome(p)).toEqual({
        outcome: "interrupted",
        diagnostic: "cancelled",
      });
    });
  });

  describe("runs that never started a container", () => {
    const before = (field: ObservationField, value: string): Observation =>
      set(
        set(initialObservation(), field, value as never),
        "removal",
        "notStarted",
      );

    test("content missing before any container", () => {
      expect(decideOutcome(before("contentCheck", "missing"))).toEqual({
        outcome: "failed",
        diagnostic: "content-missing",
      });
    });

    test("a cancel while waiting for a place", () => {
      expect(decideOutcome(before("end", "cancelled"))).toEqual({
        outcome: "interrupted",
        diagnostic: "cancelled",
      });
    });

    test("notStarted after a start was attempted is not proof of absence", () => {
      const o = set(
        set(good(), "containerStart", "failed"),
        "removal",
        "notStarted",
      );
      expect(decideOutcome(o).diagnostic).toBe("container-not-removed");
    });
  });
});

describe("retries", () => {
  test("request-invalid gives the work item up after its attempt", () => {
    expect(retries("request-invalid")).toBe(false);
  });

  test.each(diagnostics.filter((d) => d !== "request-invalid"))(
    "%s sends the work item back to the queue, up to the attempt limit",
    (diagnostic) => {
      expect(retries(diagnostic)).toBe(true);
    },
  );
});
