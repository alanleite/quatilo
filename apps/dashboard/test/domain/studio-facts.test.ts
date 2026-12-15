import { describe, expect, test } from "bun:test";
import { readEvent } from "@quatilo/contracts";
import type { FactRow, WorkItemRow } from "../../src/domain/rows.ts";
import {
  shortId,
  studioNamesOf,
  studioStoryOf,
} from "../../src/domain/studio-facts.ts";
import { studioIds, studioSeed } from "../../src/testing/seed.ts";

const facts: readonly FactRow[] = studioSeed.facts.map((fact, index) => ({
  ...fact,
  order: String(index + 1),
}));
const items: readonly WorkItemRow[] = studioSeed.items.map((item, index) => ({
  ...item,
  seq: String(index + 1),
  flowOrdinal: 1,
}));
const names = studioNamesOf(items, facts);
const byType = (type: string, n = 0) =>
  facts.filter((fact) => fact.type === type)[n] as FactRow;
const story = (fact: FactRow) => studioStoryOf(fact, names);

describe("the Studio seed", () => {
  test("every fact is one Studio writes, as @quatilo/contracts reads it", () => {
    for (const fact of facts) {
      const read = readEvent({
        order: Number(fact.order),
        id: fact.id,
        type: fact.type,
        version: fact.version,
        time: fact.time,
        producer: fact.producer,
        actor: { kind: fact.actorKind, id: fact.actorId },
        artifact: fact.artifact,
        ...(fact.artifactVersion === null
          ? {}
          : { artifactVersion: fact.artifactVersion }),
        flowRun: fact.flowRun,
        payload: fact.payload,
      });
      expect({ type: fact.type, ok: read.ok }).toEqual({
        type: fact.type,
        ok: true,
      });
    }
  });
});

describe("studioStoryOf", () => {
  test("an approval says who approved which version of which step of which flow, tied to its round", () => {
    expect(story(byType("version.approved", 1))).toEqual({
      by: "mina",
      byPerson: true,
      chip: "approved",
      kind: "approval",
      subject: "Frame the bet",
      number: 1,
      itemId: studioIds.item,
      text: "mina approved version 1 of Frame the bet in Idea, as product, engineering",
    });
  });

  test("a revision request names the person and says when it does not count", () => {
    expect(story(byType("version.revision-requested"))).toMatchObject({
      by: "revisor",
      chip: "revision requested",
      kind: "revision",
      itemId: studioIds.item,
      text: "revisor requested a revision of version 1 of Frame the bet in Idea, as analyst · does not count toward the rule",
    });
  });

  test("a version from a round and one from the declared fields", () => {
    expect(story(byType("version.recorded", 1))).toMatchObject({
      by: "Studio",
      byPerson: false,
      chip: "version recorded",
      kind: "version",
      number: 1,
      itemId: studioIds.item,
      text: "Studio recorded version 1 of Frame the bet in Idea, written by its round · 9 fields, 1 file",
    });
    expect(story(byType("version.recorded"))).toMatchObject({
      by: "mina",
      subject: "Register",
      itemId: null,
      text: "Studio recorded version 1 of Register in Idea, from the fields the flow declares, on mina's action · 4 fields, 0 files",
    });
  });

  test("a finished step says its rule was met and by whose approval", () => {
    expect(story(byType("step.finished", 1))).toMatchObject({
      chip: "step finished",
      kind: "lifecycle",
      itemId: studioIds.item,
      text: "Frame the bet in Idea finished on version 1: its rule was met, every counted reaction an approval, the last by mina",
    });
  });

  test("a flow run's start and end name the flow", () => {
    expect(story(byType("flow-run.started"))).toMatchObject({
      chip: "flow run started",
      kind: "lifecycle",
      subject: "Idea",
      number: null,
      itemId: null,
      text: "mina started Idea (flow version 1) on artifact f1000001",
    });
    expect(story(byType("flow-run.finished"))).toMatchObject({
      chip: "flow run finished",
      subject: "Idea",
      text: "Idea finished: its last step finished on mina's approval",
    });
  });

  test("a failed round says its attempts and first problem, tied to the round enqueued before it", () => {
    const failed = byType("round.failed");
    expect(story(failed)).toMatchObject({
      by: "Studio",
      chip: "round failed",
      kind: "failure",
      number: null,
      itemId: null,
      text: "The round of Frame the bet in Idea failed after 3 attempts and waits for a person: fields.json: field hypothesis is missing (+1 more)",
    });
    expect(
      studioStoryOf({ ...failed, time: "2026-12-08T12:30:00.000Z" }, names)
        ?.itemId,
    ).toBe(studioIds.item);
  });

  test("names fall back to the ids when the board has no round and no start", () => {
    const bare = studioNamesOf([], []);
    expect(studioStoryOf(byType("version.approved", 1), bare)).toMatchObject({
      subject: "Frame",
      itemId: null,
      text: "mina approved version 1 of Frame in flow run f2000001, as product, engineering",
    });
    expect(studioStoryOf(byType("flow-run.started"), bare)?.subject).toBe(
      "Idea",
    );
    expect(
      studioStoryOf({ ...byType("flow-run.finished"), payload: {} }, bare)
        ?.text,
    ).toBe(
      "flow run f2000001 finished: its last step finished on mina's approval",
    );
  });

  test("a flow run's finish names its flow for the other facts when the start left the board", () => {
    const left = studioNamesOf([], [byType("flow-run.finished")]);
    expect(studioStoryOf(byType("version.approved", 1), left)?.text).toBe(
      "mina approved version 1 of Frame in Idea, as product, engineering",
    );
  });

  test("a recorded version whose round is missing or malformed has no story", () => {
    const recorded = byType("version.recorded");
    const payload = recorded.payload as Record<string, unknown>;
    for (const round of [undefined, 3, ""])
      expect(
        studioStoryOf({ ...recorded, payload: { ...payload, round } }, names),
      ).toBeNull();
  });

  test("the round of a later version is the item that wrote it", () => {
    const second: WorkItemRow = {
      ...(items[0] as WorkItemRow),
      id: "second",
      seq: "2",
      payload: {
        session: { skill: "revise-bet" },
        input: { step: { id: "frame", name: "Frame the bet", version: 2 } },
      },
    };
    const both = studioNamesOf([second, ...items], facts);
    const approval = byType("version.approved", 1);
    expect(studioStoryOf(approval, both)?.itemId).toBe(studioIds.item);
    expect(
      studioStoryOf(
        {
          ...approval,
          payload: { ...(approval.payload as object), number: 2 },
        },
        both,
      )?.itemId,
    ).toBe("second");
  });

  test("a fact that is not Studio's, or lacks its step, has no story", () => {
    expect(
      studioStoryOf(
        { ...byType("version.approved"), producer: "runner" },
        names,
      ),
    ).toBeNull();
    expect(
      studioStoryOf(
        { ...byType("step.finished"), type: "plan.approved" },
        names,
      ),
    ).toBeNull();
    expect(
      studioStoryOf({ ...byType("version.approved"), payload: null }, names),
    ).toBeNull();
    expect(
      studioStoryOf(
        { ...byType("version.approved"), payload: { step: "frame", roles: 3 } },
        names,
      )?.text,
    ).toBe("mina approved a version of Frame the bet in Idea");
  });

  test("an artifact reads by its first 8 characters, as in the Studio web app", () => {
    expect(shortId(studioIds.artifact)).toBe("f1000001");
    expect(shortId("example-flow-run-22")).toBe("example-flow-run-22");
  });
});
