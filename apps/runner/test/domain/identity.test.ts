// The Runner's identity as values (spec 006, FR-001 to FR-003, FR-007,
// FR-010, FR-012).
import { describe, expect, test } from "bun:test";
import {
  actorOf,
  claimerOf,
  holderOf,
  isLeftoverMarker,
  leftoverLabels,
  ownerLabels,
  runnerName,
} from "../../src/domain/identity.ts";

describe("runnerName", () => {
  test("the configured name wins over the hostname", () => {
    expect(runnerName("runner-a", "Runner-B.local")).toEqual({
      name: "runner-a",
    });
  });

  test("without one, the hostname's first label, lowercased", () => {
    expect(runnerName(undefined, "Runner-B.local")).toEqual({
      name: "runner-b",
    });
    expect(runnerName(undefined, "runner-c.localdomain")).toEqual({
      name: "runner-c",
    });
    expect(runnerName(undefined, "runner-a")).toEqual({ name: "runner-a" });
  });

  test.each([
    ["Runner-A"],
    ["runner-a\n"],
    ["runner-a\r"],
    [`${"a".repeat(63)}\n`],
    ["run_er"],
    ["-a"],
    ["a-"],
    [""],
    ["a".repeat(64)],
  ])("a configured name %p is refused", (name) => {
    expect(runnerName(name, "runner-b")).toHaveProperty("problems");
  });

  test("63 characters is the longest name", () => {
    expect(runnerName("a".repeat(63), "x")).toEqual({ name: "a".repeat(63) });
  });

  test.each([
    [""],
    [".local"],
    ["Mac_Studio.local"],
    [`${"a".repeat(64)}.local`],
  ])("a hostname %p that gives no valid name is refused", (hostname) => {
    const result = runnerName(undefined, hostname);
    expect(result).toHaveProperty("problems");
    if ("problems" in result)
      expect(result.problems[0]).toContain("set name in the configuration");
  });
});

describe("claimer and holder", () => {
  const identity = { name: "runner-a", instance: "1f2e" };

  test("the claimer is name/instance and parses back", () => {
    expect(claimerOf(identity)).toBe("runner-a/1f2e");
    expect(holderOf(claimerOf(identity))).toEqual(identity);
  });

  test.each([
    [null],
    ["runner-a"],
    ["runner-a/"],
    ["Runner-A/1f2e"],
    ["/1f2e"],
  ])("%p is no holder", (claimer) => {
    expect(holderOf(claimer)).toBeNull();
  });
});

test("the actor names the Runner", () => {
  expect(actorOf("runner-b")).toEqual({
    kind: "component",
    id: "runner/runner-b",
  });
});

describe("labels and markers", () => {
  const owner = {
    name: "runner-a",
    instance: "1f2e",
    command: "serve",
  } as const;

  test("a run container carries the owner and the run", () => {
    expect(ownerLabels(owner, "run-1-2")).toEqual({
      "quatilo.runner": "runner-a",
      "quatilo.runner.instance": "1f2e",
      "quatilo.runner.command": "serve",
      "quatilo.run": "run-1-2",
    });
  });

  test("leftovers are what serve of this name started, whatever the instance", () => {
    expect(leftoverLabels("runner-a")).toEqual({
      "quatilo.runner": "runner-a",
      "quatilo.runner.command": "serve",
    });
  });

  test("a marker is a leftover only with the same name and command", () => {
    expect(isLeftoverMarker({ ...owner, instance: "old" }, owner)).toBe(true);
    expect(isLeftoverMarker({ ...owner, name: "runner-b" }, owner)).toBe(false);
    expect(isLeftoverMarker({ ...owner, command: "run-step" }, owner)).toBe(
      false,
    );
    for (const marker of [null, "runner-a", 1, {}])
      expect(isLeftoverMarker(marker, owner)).toBe(false);
  });
});
