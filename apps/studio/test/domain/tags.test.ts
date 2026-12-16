// Artifact tags in the domain (specs/109-artifact-tags): the normal form, a
// flow's and a step's tags in the workspace, and the set after a change.
import { describe, expect, test } from "bun:test";
import { isTag, tagMaxLength } from "@quatilo/contracts";
import { isProblems } from "../../src/domain/catalog.ts";
import { startFlowRun } from "../../src/domain/decisions.ts";
import { isRefusal } from "../../src/domain/errors.ts";
import { parseFlow } from "../../src/domain/flow.ts";
import { encodeCursor, parseCursor } from "../../src/domain/list-cursor.ts";
import { parseListQuery } from "../../src/domain/list-query.ts";
import { applyChanges } from "../../src/domain/run.ts";
import { nextTags, retag } from "../../src/domain/tags.ts";
import {
  catalog,
  context,
  flowOf,
  reviewYaml,
} from "../../src/testing/fixtures.ts";

const problemsOf = (value: unknown) =>
  isProblems(value) ? value.problems.join("\n") : "";

describe("a tag's normal form", () => {
  test("lowercase letters, digits, - and :, starting with a letter or digit, at most 32 characters", () => {
    expect(tagMaxLength).toBe(32);
    for (const tag of [
      "hotfix",
      "long-term-plan",
      "team:payments",
      "p1",
      "2026",
      "a".repeat(32),
    ])
      expect(isTag(tag)).toBe(true);
    for (const tag of [
      "",
      "Hotfix",
      "long term",
      " hotfix",
      "hotfix ",
      "-hotfix",
      ":x",
      "hot_fix",
      "hot.fix",
      "héllo",
      "a".repeat(33),
    ])
      expect(isTag(tag)).toBe(false);
  });
});

describe("tags in a flow", () => {
  const withTags = (flowTags: unknown, stepTags?: unknown) => ({
    ...reviewYaml,
    ...(flowTags === undefined ? {} : { tags: flowTags }),
    steps: [
      {
        ...reviewYaml.steps[0],
        ...(stepTags === undefined ? {} : { tags: stepTags }),
      },
    ],
  });

  test("a flow declares initial tags and a step applies and removes tags", () => {
    expect(
      parseFlow(
        withTags(["long-term-plan"], {
          apply: ["approved"],
          remove: ["draft"],
        }),
        catalog,
      ),
    ).toMatchObject({
      tags: ["long-term-plan"],
      steps: [{ tags: { apply: ["approved"], remove: ["draft"] } }],
    });
    const onlyRemove = parseFlow(
      withTags(undefined, { remove: ["draft"] }),
      catalog,
    );
    expect(onlyRemove).toMatchObject({
      steps: [{ tags: { apply: [], remove: ["draft"] } }],
    });
    expect(onlyRemove).not.toHaveProperty("tags");
    expect(parseFlow(reviewYaml, catalog)).not.toHaveProperty("tags");
    expect(
      (parseFlow(reviewYaml, catalog) as unknown as { steps: object[] })
        .steps[0],
    ).not.toHaveProperty("tags");
  });

  test("a tag out of its normal form, a repeated tag or an empty change refuses the flow", () => {
    for (const [yaml, problem] of [
      [withTags(["Hotfix"]), "tags.0"],
      [withTags(["long term"]), "tags.0"],
      [withTags(["a".repeat(33)]), "tags.0"],
      [withTags([]), "tags"],
      [withTags(["x", "x"]), "tags: the tag x is repeated"],
      [withTags(undefined, {}), "steps.0.tags: names no tag"],
      [withTags(undefined, { apply: [] }), "steps.0.tags.apply"],
      [
        withTags(undefined, { apply: ["x", "x"] }),
        "steps.0.tags.apply: the tag x is repeated",
      ],
      [
        withTags(undefined, { remove: ["y", "y"] }),
        "steps.0.tags.remove: the tag y is repeated",
      ],
      [
        withTags(undefined, { apply: ["x"], remove: ["x"] }),
        "the tag x is both applied and removed",
      ],
      [withTags(undefined, { add: ["x"] }), "steps.0.tags"],
      [withTags(undefined, { apply: ["Bad"] }), "steps.0.tags.apply.0"],
    ] as const)
      expect(problemsOf(parseFlow(yaml, catalog))).toContain(problem);
  });
});

describe("the set after a change", () => {
  test("applies then removes, keeps each tag once and sorts", () => {
    expect(nextTags([], { apply: ["b", "a", "b"], remove: [] })).toEqual([
      "a",
      "b",
    ]);
    expect(
      nextTags(["a", "c"], { apply: ["b", "a"], remove: ["c", "missing"] }),
    ).toEqual(["a", "b"]);
    expect(nextTags(["a"], { apply: [], remove: [] })).toEqual(["a"]);
  });

  test("a change that leaves the set as it was records nothing", () => {
    const flow = flowOf({ ...reviewYaml, tags: ["hotfix"] });
    const started = startFlowRun(
      { artifact: null, flow, person: "ana" },
      context(),
    );
    if (isRefusal(started)) throw new Error(started.message);
    const artifact = applyChanges(
      {
        id: "",
        createdBy: "",
        createdAt: "",
        title: null,
        titleEditedByPerson: false,
        tags: [],
        archivedAt: null,
        archivedBy: null,
        library: { files: [], revision: 0 },
        currentFlowRun: null,
        runs: [],
      },
      started.changes,
    );
    expect(artifact.tags).toEqual(["hotfix"]);
    const again = retag(artifact, started.flowRun, null, {
      id: () => "unused",
      time: "2026-12-15T00:00:00.000Z",
      actor: { kind: "component", id: "studio" },
    });
    expect(again).toEqual({ changes: [], facts: [], work: [] });
  });
});

describe("the list's tag and finished flow filters", () => {
  const query = (q: Readonly<Record<string, string | undefined>>) =>
    parseListQuery(
      Object.fromEntries(
        Object.entries(q).flatMap(([k, v]) =>
          v === undefined ? [] : [[k, [v]]],
        ),
      ),
    );

  test("parses a tag in its normal form and a flow id, and refuses others", () => {
    expect(
      query({ tag: "hotfix", finishedFlow: "plan" })?.filters,
    ).toMatchObject({ tag: "hotfix", finishedFlow: "plan" });
    expect(query({})?.filters).toMatchObject({ tag: null, finishedFlow: null });
    for (const bad of [
      { tag: "Hotfix" },
      { tag: "" },
      { tag: "a b" },
      { finishedFlow: "" },
      { finishedFlow: "a".repeat(49) },
      { finishedFlow: "Plan!" },
    ])
      expect(query(bad)).toBeNull();
  });

  test("a cursor is bound to its tag and finished flow", () => {
    const filters = {
      archive: "active" as const,
      flow: null,
      step: null,
      needsMe: false,
      updatedSince: null,
      tag: "hotfix",
      finishedFlow: "plan",
    };
    const position = {
      createdAt: "2026-12-13T12:13:14.123456Z",
      id: "dfb95919-e9bb-4b8b-9f08-9f34b88a2e99",
    };
    const cursor = encodeCursor(position, filters);
    expect(parseCursor(cursor, filters)).toEqual(position);
    expect(parseCursor(cursor, { ...filters, tag: "other" })).toBeNull();
    expect(parseCursor(cursor, { ...filters, tag: null })).toBeNull();
    expect(parseCursor(cursor, { ...filters, finishedFlow: null })).toBeNull();
    const old = encodeCursor(position, {
      archive: "active",
      flow: null,
      step: null,
      needsMe: false,
      updatedSince: null,
    });
    expect(
      parseCursor(old, { ...filters, tag: null, finishedFlow: null }),
    ).toEqual(position);
  });
});
