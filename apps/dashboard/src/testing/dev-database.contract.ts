// The contract every DevDatabase passes: the PostgreSQL adapter and the fake.
import { afterAll, describe, expect, test } from "bun:test";
import { boardTimeline, factsView } from "../domain/board.ts";
import type { Problem, Read } from "../domain/rows.ts";
import { studioNamesOf, studioStoryOf } from "../domain/studio-facts.ts";
import type { DevDatabase } from "../ports.ts";
import {
  hashes,
  ids,
  launchIds,
  launchSeed,
  libraryIds,
  librarySeed,
  type Seed,
  type Situation,
  standardSeed,
  studioIds,
  studioSeed,
} from "./seed.ts";

export type DevDatabaseSetup = (
  seed: Seed,
  situation: Situation,
) => Promise<DevDatabase>;

const data = <T>(read: Read<T>): T => {
  if (!read.ok)
    throw new Error(`expected data, got ${JSON.stringify(read.problem)}`);
  return read.data;
};

const problem = <T>(read: Read<T>): Problem => {
  if (read.ok) throw new Error("expected a problem, got data");
  return read.problem;
};

const allFacts = { type: null, producer: null, limit: 100 };

export function devDatabaseSuite(
  name: string,
  setup: DevDatabaseSetup,
  dispose: () => Promise<void> = async () => {},
) {
  describe(`dev database contract: ${name}`, () => {
    afterAll(dispose);

    test("the stamp is the same for the same data and changes with any shown change", async () => {
      const stampOf = async (seed: Seed, situation: Situation = {}) =>
        (await setup(seed, situation)).stamp();
      const base = await stampOf(standardSeed);
      expect(await stampOf(standardSeed)).toBe(base);
      const [itemA, itemB] = standardSeed.items;
      const lastAttempt = standardSeed.attempts[2];
      if (!itemA || !itemB || !lastAttempt) throw new Error("seed changed");
      const changes: readonly Seed[] = [
        { ...standardSeed, facts: standardSeed.facts.slice(0, 4) },
        {
          ...standardSeed,
          items: [itemA, { ...itemB, leaseEndsAt: "2026-12-07T10:40:00.000Z" }],
        },
        {
          ...standardSeed,
          items: [itemA, { ...itemB, state: "completed", leaseEndsAt: null }],
        },
        {
          ...standardSeed,
          attempts: [
            ...standardSeed.attempts.slice(0, 2),
            {
              ...lastAttempt,
              endedAt: "2026-12-07T10:29:00.000Z",
              ending: "completed",
            },
          ],
        },
        { ...standardSeed, contents: standardSeed.contents.slice(0, 2) },
        { ...standardSeed, readers: [{ reader: "studio", lastOrder: "5" }] },
      ];
      for (const changed of changes)
        expect(await stampOf(changed)).not.toBe(base);
      expect(await stampOf(standardSeed, { missing: ["workItems"] })).not.toBe(
        base,
      );
      expect(typeof (await stampOf(standardSeed, { unreachable: true }))).toBe(
        "string",
      );
    });

    test("reports its clock and a read-only session", async () => {
      const db = await setup(standardSeed, {});
      const status = data(await db.status());
      expect(status.readOnly).toBe(true);
      expect(Number.isNaN(Date.parse(status.now))).toBe(false);
    });

    test("reads facts newest first, with totals and facets", async () => {
      const db = await setup(standardSeed, {});
      const facts = data(await db.facts(allFacts));
      expect(facts.total).toBe(5);
      expect(facts.lastOrder).toBe("5");
      expect(facts.rows.map((fact) => fact.order)).toEqual([
        "5",
        "4",
        "3",
        "2",
        "1",
      ]);
      expect(facts.rows[1]).toEqual({
        ...standardSeed.facts[3],
        order: "4",
      } as never);
      expect(facts.facets).toEqual([
        { type: "plan.approved", producer: "studio", count: 1 },
        { type: "run.container-started", producer: "runner", count: 1 },
        { type: "run.finished", producer: "runner", count: 1 },
        { type: "run.place-taken", producer: "runner", count: 1 },
        { type: "run.validated", producer: "runner", count: 1 },
      ]);
    });

    test("orders facts and items by number, not as text", async () => {
      const [fact] = standardSeed.facts;
      const [item] = standardSeed.items;
      if (!fact || !item) throw new Error("seed changed");
      const uuid = (n: number) =>
        `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
      const db = await setup(
        {
          ...standardSeed,
          facts: Array.from({ length: 11 }, (_, i) => ({
            ...fact,
            id: uuid(i),
          })),
          items: Array.from({ length: 11 }, (_, i) => ({
            ...item,
            id: uuid(100 + i),
          })),
          attempts: [],
        },
        {},
      );
      const facts = data(await db.facts({ ...allFacts, limit: 3 }));
      expect(facts.rows.map((row) => row.order)).toEqual(["11", "10", "9"]);
      const queue = data(await db.queue());
      expect(queue.items.slice(0, 3).map((row) => row.seq)).toEqual([
        "11",
        "10",
        "9",
      ]);
    });

    test("filters facts by type and producer and limits them", async () => {
      const db = await setup(standardSeed, {});
      const byProducer = data(
        await db.facts({ ...allFacts, producer: "runner", limit: 2 }),
      );
      expect(byProducer.rows.map((fact) => fact.order)).toEqual(["4", "3"]);
      expect(byProducer.total).toBe(5);
      const byType = data(
        await db.facts({ ...allFacts, type: "plan.approved" }),
      );
      expect(byType.rows.map((fact) => fact.id)).toEqual([ids.fact5]);
      const none = data(
        await db.facts({
          ...allFacts,
          type: "run.finished",
          producer: "studio",
        }),
      );
      expect(none.rows).toEqual([]);
    });

    test("reads the queue: states, newest items, attempts in order and each attempt's facts", async () => {
      const db = await setup(standardSeed, {});
      const queue = data(await db.queue());
      expect(queue.states).toEqual([
        { state: "claimed", count: 1 },
        { state: "completed", count: 1 },
      ]);
      expect(queue.items.map((item) => [item.seq, item.id])).toEqual([
        ["2", ids.itemB],
        ["1", ids.itemA],
      ]);
      expect(queue.items[0]).toEqual({
        ...standardSeed.items[1],
        seq: "2",
        flowOrdinal: 1,
      } as never);
      expect(queue.attempts).toEqual([...standardSeed.attempts]);
      expect(data(queue.runFacts)).toEqual([
        {
          itemId: ids.itemA,
          attempt: 1,
          place: "2",
          actor: "component:runner",
          ended: null,
          evidence: null,
          problems: null,
          fallback: null,
          steps: [
            { type: "run.validated", time: "2026-12-07T10:00:01.000Z" },
            { type: "run.place-taken", time: "2026-12-07T10:00:02.000Z" },
            { type: "run.container-started", time: "2026-12-07T10:00:03.000Z" },
            { type: "run.finished", time: "2026-12-07T10:05:00.000Z" },
          ],
        },
      ]);
    });

    test("gathers each attempt's facts: the ending, evidence, refusal, fallback and first actor", async () => {
      const [validated] = standardSeed.facts;
      if (!validated) throw new Error("seed changed");
      const at = (second: number) =>
        `2026-12-07T10:20:${String(second).padStart(2, "0")}.000Z`;
      const runFact = (
        n: number,
        type: string,
        payload: unknown,
        actorId = "runner/runner-b",
      ) => ({
        ...validated,
        id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`,
        type,
        time: at(n),
        actorId,
        causedBy: ids.itemB,
        payload,
      });
      const db = await setup(
        {
          ...standardSeed,
          facts: [
            runFact(1, "run.validated", { attempt: 2 }),
            runFact(2, "run.place-taken", { attempt: 2, place: 0 }),
            runFact(3, "run.evidence-stored", {
              attempt: 2,
              evidence: hashes.brief,
            }),
            runFact(4, "run.refused", { attempt: 2, problems: ["no skill"] }),
            runFact(8, "run.model-fallback", {
              attempt: 2,
              to: { model: "a/first" },
              reason: "rate-limit",
            }),
            runFact(9, "run.model-fallback", {
              attempt: 2,
              to: { model: "b/second" },
              reason: "usage-limit",
            }),
            runFact(
              5,
              "run.attempt-ended",
              { attempt: 2, ending: "result", result: { durationMs: 7 } },
              "runner/runner-a",
            ),
            runFact(6, "run.validated", { attempt: "x" }),
            runFact(7, "run.validated", [1, 2]),
          ],
        },
        {},
      );
      const rows = data(data(await db.queue()).runFacts);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        itemId: ids.itemB,
        attempt: 2,
        place: "0",
        actor: "component:runner/runner-b",
        ended: { attempt: 2, ending: "result", result: { durationMs: 7 } },
        evidence: hashes.brief,
        problems: ["no skill"],
        fallback: {
          attempt: 2,
          to: { model: "b/second" },
          reason: "usage-limit",
        },
      });
      expect(rows[0]?.steps.map((step) => step.type)).toEqual([
        "run.validated",
        "run.place-taken",
        "run.evidence-stored",
        "run.refused",
        "run.model-fallback",
        "run.model-fallback",
        "run.attempt-ended",
      ]);
    });

    test("reads an attempt's other columns, such as who claimed it, and numbers items in their flow run by skill", async () => {
      const [itemA, itemB] = standardSeed.items;
      const [first, second, third] = standardSeed.attempts;
      if (!itemA || !itemB || !first || !second || !third)
        throw new Error("seed changed");
      const note = { session: { skill: "short-note" } };
      const uuid = (n: number) =>
        `00000000-0000-4000-8000-0000000002${String(n).padStart(2, "0")}`;
      const db = await setup(
        {
          ...standardSeed,
          items: [
            itemA,
            itemB,
            { ...itemA, id: uuid(1), payload: note },
            { ...itemA, id: uuid(2), payload: note, flowRun: "flow-run-8" },
            { ...itemA, id: uuid(3), payload: note },
          ],
          attempts: [
            { ...first, extra: { claimed_by: "runner-a/7f3a" } },
            { ...second, extra: { claimed_by: "runner-b/9b1c" } },
            { ...third, extra: {} },
          ],
        },
        {},
      );
      const queue = data(await db.queue());
      expect(queue.attempts.map((row) => row.extra)).toEqual([
        { claimed_by: "runner-a/7f3a" },
        { claimed_by: "runner-b/9b1c" },
        {},
      ]);
      expect(queue.items.map((item) => [item.id, item.flowOrdinal])).toEqual([
        [uuid(3), 2],
        [uuid(2), 1],
        [uuid(1), 1],
        [ids.itemB, 1],
        [ids.itemA, 1],
      ]);
    });

    test("lists contents newest cited first, with the first citing time and path", async () => {
      const db = await setup(standardSeed, {});
      const contents = data(await db.contents());
      expect(contents.total).toBe(3);
      expect(contents.bytes).toBe(7 + 12 + 4);
      expect(contents.citations).toBeNull();
      expect(contents.rows).toEqual([
        {
          hash: hashes.brief,
          size: 12,
          maybeText: true,
          firstSeen: "2026-12-07T10:07:00.000Z",
          path: "brief.md",
        },
        {
          hash: hashes.spec,
          size: 7,
          maybeText: true,
          firstSeen: "2026-12-07T10:05:00.000Z",
          path: "spec.md",
        },
        {
          hash: hashes.binary,
          size: 4,
          maybeText: false,
          firstSeen: null,
          path: null,
        },
      ]);
    });

    test("reads the first bytes of a content and its size, or null for an unknown hash", async () => {
      const db = await setup(standardSeed, {});
      const spec = data(await db.content(hashes.spec, 3));
      expect(spec?.size).toBe(7);
      expect([...(spec?.head ?? [])]).toEqual([
        ...new TextEncoder().encode("# S"),
      ]);
      expect(data(await db.content(hashes.unknown, 100))).toBeNull();
    });

    test("reads the readers' positions in order", async () => {
      const db = await setup(standardSeed, {});
      expect(data(await db.readers())).toEqual([
        { reader: "orchestrator", lastOrder: "2" },
        { reader: "studio", lastOrder: "0" },
      ]);
    });

    test("lists artifacts newest changed first, with their flow, step and library in numbers", async () => {
      const db = await setup(librarySeed, {});
      const read = data(await db.artifacts());
      expect(read.total).toBe(2);
      expect(read.archived).toBe(1);
      expect(read.rows).toEqual([
        {
          id: libraryIds.checkout,
          title: "Checkout v2",
          createdBy: "ana",
          createdAt: "2026-12-07T09:00:00.000Z",
          updatedAt: "2026-12-07T10:10:00.000Z",
          archivedAt: null,
          archivedBy: null,
          selectionRevision: 3,
          currentFlowRun: null,
          flowName: "Change",
          flowRunState: "running",
          stepName: "Plan",
          stepState: "writing",
          flowRuns: 1,
          files: 3,
          considered: 2,
          libraryBytes: 21,
          comments: 3,
        },
        {
          id: libraryIds.archived,
          title: "Gift cards",
          createdBy: "alan",
          createdAt: "2026-12-06T09:00:00.000Z",
          updatedAt: "2026-12-07T08:00:00.000Z",
          archivedAt: "2026-12-07T08:00:00.000Z",
          archivedBy: "alan",
          selectionRevision: 0,
          currentFlowRun: null,
          flowName: null,
          flowRunState: null,
          stepName: null,
          stepState: null,
          flowRuns: 0,
          files: 0,
          considered: 0,
          libraryBytes: 0,
          comments: 0,
        },
      ]);
    });

    test("reads one artifact with its flow runs, versions, comments, reactions, library and history, or null", async () => {
      const db = await setup(librarySeed, {});
      const read = data(await db.artifact(libraryIds.checkout));
      if (read === null) throw new Error("expected the artifact");
      const studio = librarySeed.studio;
      if (!studio) throw new Error("seed changed");
      expect(read.artifact.title).toBe("Checkout v2");
      expect(read.flowRuns).toEqual(
        studio.flowRuns.map(({ artifact: _, ...run }) => run),
      );
      expect(read.steps).toEqual(studio.steps);
      expect(read.versions).toEqual(studio.versions);
      expect(read.files).toEqual(studio.files);
      expect(read.fields).toEqual(studio.fields);
      expect(read.comments.map((c) => [c.seq, c.person, c.anchor])).toEqual([
        ["3", "alan", null],
        ["2", "bruno", { file: "mockup.html", data: { x: 1.5, y: "top" } }],
        ["1", "ana", { file: "mockup.html", data: { x: 0.25, y: 0.5 } }],
      ]);
      expect(
        read.reactions.map((r) => [r.seq, r.person, r.kind, r.roles, r.counts]),
      ).toEqual([
        ["2", "bruno", "request-revision", ["engineering"], false],
        ["1", "ana", "approve", ["product"], true],
      ]);
      expect(read.library.map((f) => [f.name, f.considered, f.size])).toEqual([
        ["notes.md", true, 7],
        ["research.md", true, 10],
        ["sketch.png", false, 4],
      ]);
      expect(
        read.actions.map((a) => [
          a.seq,
          a.action,
          a.person,
          a.round,
          a.version,
        ]),
      ).toEqual([
        ["4", "added", null, libraryIds.round, 1],
        ["3", "disregarded", "alan", null, null],
        ["2", "attached", "ana", null, null],
        ["1", "attached", "ana", null, null],
      ]);
      expect(data(await db.artifact(libraryIds.archived))?.flowRuns).toEqual(
        [],
      );
      expect(
        data(await db.artifact("a0000000-0000-4000-8000-0000000000ff")),
      ).toBeNull();
    });

    test("the stamp changes when Studio's artifacts, library or comments change", async () => {
      const studio = librarySeed.studio;
      if (!studio) throw new Error("seed changed");
      const stampOf = async (seed: Seed) => (await setup(seed, {})).stamp();
      const base = await stampOf(librarySeed);
      const [notes, ...others] = studio.library;
      if (!notes) throw new Error("seed changed");
      expect(
        await stampOf({
          ...librarySeed,
          studio: {
            ...studio,
            library: [{ ...notes, considered: false }, ...others],
          },
        }),
      ).not.toBe(base);
      expect(
        await stampOf({
          ...librarySeed,
          studio: { ...studio, comments: studio.comments.slice(0, 2) },
        }),
      ).not.toBe(base);
      expect(
        await stampOf({
          ...librarySeed,
          studio: {
            ...studio,
            steps: studio.steps.map((step) => ({ ...step, state: "open" })),
          },
        }),
      ).not.toBe(base);
      expect(
        await stampOf({
          ...librarySeed,
          studio: { ...studio, artifacts: studio.artifacts.slice(0, 1) },
        }),
      ).not.toBe(base);
      expect(
        await stampOf({
          ...librarySeed,
          studio: { ...studio, reactions: studio.reactions.slice(0, 1) },
        }),
      ).not.toBe(base);
    });

    test("without Studio's tables, artifacts fail and the rest still reads", async () => {
      const db = await setup(librarySeed, { missing: ["artifactFiles"] });
      expect(problem(await db.artifacts()).kind).toBe("missing-table");
      expect(problem(await db.artifact(libraryIds.checkout)).kind).toBe(
        "missing-table",
      );
      expect(data(await db.facts(allFacts)).total).toBe(5);
    });

    test("reads executions newest started first with their titles and the facts about them", async () => {
      const db = await setup(launchSeed, {});
      const read = data(await db.executions());
      expect(read.total).toBe(4);
      expect(
        read.rows.map((row) => [row.id, row.state, row.artifactTitle]),
      ).toEqual([
        [launchIds.stopped, "stopped", "Checkout v2"],
        [launchIds.resolved, "cancelled", "Checkout v2"],
        [launchIds.launched, "finished", "Checkout v2"],
        [launchIds.queued, "finished", "Gift cards"],
      ]);
      expect(read.rows[0]?.document).toMatchObject({
        ended: { kind: "partial-merge" },
      });
      expect(
        read.facts.map((f) => [f.type, f.executionRun, f.actorId]),
      ).toEqual([
        ["execution-run.stopped", launchIds.stopped, "orchestrator"],
        ["execution-run.resolved", launchIds.resolved, "orchestrator"],
        ["execution-run.resolution-requested", launchIds.resolved, "alan"],
        ["execution-run.stopped", launchIds.resolved, "orchestrator"],
      ]);
    });

    test("reads launches by admission order with the approved rollout, their facts and the decisions asked", async () => {
      const db = await setup(launchSeed, {});
      const read = data(await db.launches());
      expect(
        read.rows.map((row) => [
          row.id,
          row.admissionOrder,
          row.stage,
          row.artifactTitle,
        ]),
      ).toEqual([
        [launchIds.queued, "11", "queued", "Gift cards"],
        [launchIds.launched, "10", "awaiting-comparison", "Checkout v2"],
      ]);
      expect(read.rows[1]?.rollout).toMatchObject({
        rolloutHash: hashes.brief,
      });
      expect(read.rows[0]?.rollout).toBeNull();
      expect(read.facts.map((f) => [f.sequence, f.type])).toEqual([
        ["3", "launch.decision-answered"],
        ["2", "launch.protection-checked"],
        ["1", "launch.effect-recorded"],
      ]);
      expect(read.decisions.map((d) => [d.id, d.person])).toEqual([
        [launchIds.decision, "bruno"],
      ]);
    });

    test("the stamp changes when an execution, a launch or its facts change", async () => {
      const orchestrator = launchSeed.orchestrator;
      if (!orchestrator) throw new Error("seed changed");
      const stampOf = async (seed: Seed) => (await setup(seed, {})).stamp();
      const base = await stampOf(launchSeed);
      const [first, ...rest] = orchestrator.executions;
      const [launch, ...others] = orchestrator.launches;
      if (!first || !launch) throw new Error("seed changed");
      for (const changed of [
        {
          ...orchestrator,
          executions: [{ ...first, state: "cancelled", revision: 9 }, ...rest],
        },
        {
          ...orchestrator,
          launches: [{ ...launch, stage: "promoting" }, ...others],
        },
        { ...orchestrator, launchFacts: orchestrator.launchFacts.slice(0, 2) },
      ])
        expect(
          await stampOf({ ...launchSeed, orchestrator: changed }),
        ).not.toBe(base);
    });

    test("without the launch facts, launches fail and executions still read", async () => {
      const db = await setup(launchSeed, { missing: ["launchFacts"] });
      expect(problem(await db.launches()).kind).toBe("missing-table");
      expect(data(await db.executions()).total).toBe(4);
    });

    test("lists every table of the schema by name with its rows counted", async () => {
      const db = await setup(standardSeed, {});
      const tables = data(await db.tables());
      const seeded = tables.filter((table) =>
        [
          "contents",
          "facts",
          "reader_positions",
          "work_attempts",
          "work_items",
        ].includes(table.name),
      );
      expect(seeded.map((table) => [table.name, table.rows])).toEqual([
        ["contents", 3],
        ["facts", 5],
        ["reader_positions", 2],
        ["work_attempts", 3],
        ["work_items", 2],
      ]);
      expect(tables.map((table) => table.name)).toEqual(
        tables.map((table) => table.name).toSorted(),
      );
      for (const table of tables) {
        expect(table.bytes).toBeGreaterThanOrEqual(0);
        expect(table.problem).toBeNull();
      }
    });

    test("reads a table's rows newest first, binary columns as their size, searched and paged", async () => {
      const db = await setup(standardSeed, {});
      const query = { name: "facts", offset: 0, search: "" };
      const facts = data(await db.table(query));
      if (facts === null) throw new Error("expected the facts table");
      expect(facts.order).toEqual(["order_number"]);
      expect(facts.total).toBe(5);
      expect(facts.rows.map((row) => row.order_number)).toEqual([
        "5",
        "4",
        "3",
        "2",
        "1",
      ]);
      expect(facts.columns).toContainEqual({
        name: "payload",
        type: "jsonb",
        key: false,
        identity: false,
      });
      expect(facts.rows[0]).toMatchObject({
        type: "plan.approved",
        time: "2026-12-07T10:06:00.000Z",
        payload: { comment: "ok" },
      });
      const searched = data(await db.table({ ...query, search: "CONTAINER" }));
      expect(searched?.total).toBe(1);
      expect(searched?.rows[0]?.type).toBe("run.container-started");
      expect(data(await db.table({ ...query, search: "%" }))?.total).toBe(0);
      expect(
        data(await db.table({ ...query, offset: 4 }))?.rows.map(
          (row) => row.order_number,
        ),
      ).toEqual(["1"]);
      const items = data(await db.table({ ...query, name: "work_items" }));
      expect(items?.order).toEqual(["seq"]);
      expect(items?.rows.map((row) => row.seq)).toEqual(["2", "1"]);
      const attempts = data(
        await db.table({ ...query, name: "work_attempts" }),
      );
      expect(attempts?.order).toEqual(["claimed_at"]);
      expect(attempts?.rows.map((row) => [row.item_id, row.attempt])).toEqual([
        [ids.itemB, 2],
        [ids.itemB, 1],
        [ids.itemA, 1],
      ]);
      const contents = data(await db.table({ ...query, name: "contents" }));
      expect(contents?.order).toEqual(["hash"]);
      expect(contents?.rows[0]).toEqual({
        hash: hashes.binary,
        bytes: 4,
        size: "4",
      });
      expect(
        data(await db.table({ ...query, name: "no_such_table" })),
      ).toBeNull();
    });

    test("reads a JSON value as stored, whatever its keys, and searches no JSON column", async () => {
      const [first, ...rest] = standardSeed.facts;
      if (!first) throw new Error("seed changed");
      const db = await setup(
        {
          ...standardSeed,
          facts: [
            {
              ...first,
              payload: { toISOString: "not a time", hint: "needle" },
            },
            ...rest,
          ],
        },
        {},
      );
      const page = data(
        await db.table({ name: "facts", offset: 0, search: "" }),
      );
      expect(page?.rows.at(-1)?.payload).toEqual({
        toISOString: "not a time",
        hint: "needle",
      });
      expect(
        data(await db.table({ name: "facts", offset: 0, search: "needle" }))
          ?.total,
      ).toBe(0);
    });

    test("attempts claimed by named Runners, as the queue and the Runner record them, group the timeline by Runner", async () => {
      const [validated] = standardSeed.facts;
      const [first, second, third] = standardSeed.attempts;
      if (!validated || !first || !second || !third)
        throw new Error("seed changed");
      const runFact = (
        n: number,
        type: string,
        attempt: number,
        actor: string,
        payload: Record<string, unknown> = {},
      ) => ({
        ...validated,
        id: `00000000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`,
        type,
        time: `2026-12-07T10:2${n}:00.000Z`,
        actorId: actor,
        causedBy: ids.itemB,
        payload: { attempt, ...payload },
      });
      const db = await setup(
        {
          ...standardSeed,
          facts: [
            runFact(1, "run.place-taken", 1, "runner/runner-a", { place: 0 }),
            runFact(2, "run.attempt-ended", 1, "runner/runner-b", {
              ending: "lease-expired",
              item: "waiting",
              result: null,
              attempts: null,
              holder: { name: "runner-a", instance: "7f3a" },
            }),
            runFact(3, "run.place-taken", 2, "runner/runner-b", { place: 0 }),
          ],
          attempts: [
            { ...first, extra: { claimed_by: "runner-a/7f3a" } },
            { ...second, ending: "lease-expired", extra: {} },
            { ...third, extra: { claimed_by: "runner-b/9b1c" } },
          ],
        },
        {},
      );
      const queue = data(await db.queue());
      const contents = data(await db.contents());
      const timeline = boardTimeline(
        queue,
        { ok: true, data: contents },
        "2026-12-07T10:25:00.000Z",
      );
      expect(timeline.byRunner).toBe(true);
      expect(timeline.groups.map((group) => [group.id, group.name])).toEqual([
        ["runner-a", "Runner-a"],
        ["runner-b", "Runner-b"],
      ]);
      expect(
        timeline.runs.map((run) => [run.itemId, run.attempt, run.holder]),
      ).toEqual([
        [ids.itemA, 1, "runner-a"],
        [ids.itemB, 1, "runner-a"],
        [ids.itemB, 2, "runner-b"],
      ]);
      expect(timeline.links).toEqual([
        { from: `${ids.itemB}#1`, to: `${ids.itemB}#2`, crossGroup: true },
      ]);
    });

    test("Studio's facts read back as sentences tied to the round that wrote the version, secrets masked", async () => {
      const db = await setup(studioSeed, {});
      const facts = factsView(data(await db.facts(allFacts)));
      const queue = data(await db.queue());
      const names = studioNamesOf(queue.items, facts.rows);
      const stories = facts.rows.toReversed().map((fact) => {
        const story = studioStoryOf(fact, names);
        return [story?.by, story?.chip, story?.itemId, story?.text];
      });
      expect(stories).toEqual([
        [
          "mina",
          "flow run started",
          null,
          "mina started Idea (flow version 1) on artifact f1000001",
        ],
        [
          "mina",
          "version recorded",
          null,
          "Studio recorded version 1 of Register in Idea, from the fields the flow declares, on mina's action · 4 fields, 0 files",
        ],
        [
          "mina",
          "approved",
          null,
          "mina approved version 1 of Register in Idea, as product, engineering",
        ],
        [
          "mina",
          "step finished",
          null,
          "Register in Idea finished on version 1: its rule was met, every counted reaction an approval, the last by mina",
        ],
        [
          "Studio",
          "round failed",
          null,
          "The round of Frame the bet in Idea failed after 3 attempts and waits for a person: fields.json: field hypothesis is missing (+1 more)",
        ],
        [
          "Studio",
          "version recorded",
          studioIds.item,
          "Studio recorded version 1 of Frame the bet in Idea, written by its round · 9 fields, 1 file",
        ],
        [
          "revisor",
          "revision requested",
          studioIds.item,
          "revisor requested a revision of version 1 of Frame the bet in Idea, as analyst · does not count toward the rule",
        ],
        [
          "mina",
          "approved",
          studioIds.item,
          "mina approved version 1 of Frame the bet in Idea, as product, engineering",
        ],
        [
          "mina",
          "step finished",
          studioIds.item,
          "Frame the bet in Idea finished on version 1: its rule was met, every counted reaction an approval, the last by mina",
        ],
        [
          "mina",
          "flow run finished",
          null,
          "Idea finished: its last step finished on mina's approval",
        ],
      ]);
      const timeline = boardTimeline(
        queue,
        { ok: true, data: { total: 0, bytes: 0, rows: [], citations: null } },
        "2026-12-08T13:00:00.000Z",
      );
      expect(
        timeline.runs.map((run) => [run.itemId, run.name, run.artifact]),
      ).toEqual([[studioIds.item, "Frame bet 1", studioIds.artifact]]);
      expect(JSON.stringify(facts.rows)).not.toContain("sk-live");
    });

    test("without the facts table, facts fail and the rest still reads", async () => {
      const db = await setup(standardSeed, { missing: ["facts"] });
      expect(problem(await db.facts(allFacts)).kind).toBe("missing-table");
      const queue = data(await db.queue());
      expect(queue.items).toHaveLength(2);
      expect(queue.attempts).toHaveLength(3);
      expect(problem(queue.runFacts).kind).toBe("missing-table");
      const contents = data(await db.contents());
      expect(contents.citations?.kind).toBe("missing-table");
      expect(
        contents.rows.map((row) => [row.hash, row.firstSeen, row.path]),
      ).toEqual([
        [hashes.spec, null, null],
        [hashes.brief, null, null],
        [hashes.binary, null, null],
      ]);
      expect(data(await db.readers())).toHaveLength(2);
    });

    test("without the work queue tables, the queue fails and the rest still reads", async () => {
      for (const table of ["workItems", "workAttempts"] as const) {
        const db = await setup(standardSeed, { missing: [table] });
        expect(problem(await db.queue()).kind).toBe("missing-table");
        expect(data(await db.facts(allFacts)).total).toBe(5);
        expect(data(await db.status()).readOnly).toBe(true);
      }
      const db = await setup(standardSeed, { missing: ["workItems"] });
      expect(data(await db.contents()).citations?.kind).toBe("missing-table");
    });

    test("without the contents table, contents fail and the rest still reads", async () => {
      const db = await setup(standardSeed, { missing: ["contents"] });
      expect(problem(await db.contents()).kind).toBe("missing-table");
      expect(problem(await db.content(hashes.spec, 10)).kind).toBe(
        "missing-table",
      );
      expect(data(await db.queue()).items).toHaveLength(2);
    });

    test("without the readers table, readers fail and the rest still reads", async () => {
      const db = await setup(standardSeed, { missing: ["readerPositions"] });
      expect(problem(await db.readers()).kind).toBe("missing-table");
      expect(data(await db.facts(allFacts)).total).toBe(5);
    });

    test("an unreachable database answers problems, never throws", async () => {
      const db = await setup(standardSeed, { unreachable: true });
      const reads = await Promise.all([
        db.status(),
        db.facts(allFacts),
        db.queue(),
        db.contents(),
        db.content(hashes.spec, 10),
        db.readers(),
        db.tables(),
        db.table({ name: "facts", offset: 0, search: "" }),
        db.artifacts(),
        db.artifact(libraryIds.checkout),
        db.executions(),
        db.launches(),
      ]);
      expect(reads.map((read) => problem(read as Read<unknown>).kind)).toEqual(
        Array(12).fill("unreachable"),
      );
    });
  });
}
