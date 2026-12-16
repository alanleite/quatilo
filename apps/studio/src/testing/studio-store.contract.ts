// The contract every StudioStore passes: the fake
// (test/studio-store.contract.test.ts) and the PostgreSQL adapter
// (test/integration/studio-store.contract.test.ts). An artifact the store
// gives back is the one the domain's changes describe.
import { describe, expect, test } from "bun:test";
import {
  addComment,
  type Context,
  react,
  recordAttemptEnd,
  recordAttemptStart,
  reopenStep,
  saveInput,
  startFlowRun,
} from "../domain/decisions.ts";
import { isRefusal, type Refusal } from "../domain/errors.ts";
import type { ListFilters } from "../domain/list-cursor.ts";
import { type Artifact, applyChanges, type Decided } from "../domain/run.ts";
import type { ArtifactEvents, StudioStore } from "../ports.ts";
import {
  catalog,
  context,
  flowOf,
  idea,
  review,
  reviewYaml,
} from "./fixtures.ts";

export type StudioStoreHarness<Tx> = Readonly<{
  store: StudioStore<Tx>;
  events: ArtifactEvents<Tx>;
  /** Stores content the way the Runner would, and answers its hash. */
  hashOf: (text: string) => Promise<string>;
  hasContent: (hash: string) => Promise<boolean>;
  seedWork: (artifact: string) => Promise<void>;
  seedPending: (
    artifact: string,
    type: string,
    reader: string,
  ) => Promise<() => Promise<void>>;
}>;

const commit = <T>(result: T) => ({ commit: true, result });
const rollback = <T>(result: T) => ({ commit: false, result });

const ok = <T>(value: T | Refusal): Exclude<T, Refusal> => {
  if (isRefusal(value)) throw new Error(JSON.stringify(value));
  return value as Exclude<T, Refusal>;
};

/** Inputs in a stable order: the domain and the store may order them differently. */
const normalized = (artifact: Artifact | null) =>
  artifact === null
    ? null
    : {
        ...artifact,
        runs: artifact.runs.map((run) => ({
          ...run,
          inputs: run.inputs.toSorted((a, b) =>
            `${a.stepIndex}/${a.number}/${a.field}/${a.person}`.localeCompare(
              `${b.stepIndex}/${b.number}/${b.field}/${b.person}`,
            ),
          ),
        })),
      };

export function studioStoreContract<Tx>(
  name: string,
  setup: () => Promise<StudioStoreHarness<Tx>>,
) {
  describe(`StudioStore contract: ${name}`, () => {
    test("stopped execution candidates and collection revision follow projection", async () => {
      const h = await setup();
      const started = ok(
        startFlowRun({ artifact: null, flow: idea, person: "ana" }, context()),
      );
      await step(h, null, started.artifact, started);
      const filters: ListFilters = {
        archive: "active",
        flow: null,
        step: null,
        needsMe: false,
        executionStopped: true,
        updatedSince: null,
      };
      const list = () =>
        h.store.transaction(async (tx) =>
          rollback(
            await h.store.listCandidates(tx, {
              filters,
              position: null,
              person: "ana",
              limit: 100,
            }),
          ),
        );
      const before = await h.store.collectionRevision();
      const stopped = {
        position: "2",
        artifact: started.artifact,
        type: "execution-run.stopped",
        executionRun: "run",
      };
      await h.store.transaction(async (tx) => {
        await h.events.save(tx, {
          position: "1",
          artifact: started.artifact,
          type: "execution-run.started",
          executionRun: "run",
          execution: { id: "implement" },
        });
        await h.events.save(tx, stopped);
        await h.events.save(tx, stopped);
        return commit(null);
      });
      expect(await h.store.collectionRevision()).toBe(before + 1);
      expect((await list())[0]?.stoppedExecutions).toEqual(["implement"]);
      await h.store.transaction(async (tx) => {
        await h.events.save(tx, {
          position: "3",
          artifact: started.artifact,
          type: "execution-run.resolved",
          executionRun: "run",
        });
        return rollback(null);
      });
      expect(await h.store.collectionRevision()).toBe(before + 1);
      expect(await list()).toHaveLength(1);
      await h.store.transaction(async (tx) => {
        await h.events.save(tx, {
          position: "3",
          artifact: started.artifact,
          type: "execution-run.resolved",
          executionRun: "run",
        });
        return commit(null);
      });
      expect(await h.store.collectionRevision()).toBe(before + 2);
      expect(await list()).toEqual([]);
    });
    test("library action and operation receipt roll back with the artifact", async () => {
      const h = await setup();
      const artifact = "a1d93f0c-7454-4c65-858a-cb7b32955d84";
      const hash = await h.hashOf("reference");
      const file = {
        id: "589d7b1a-8f06-4a77-89d5-680319a094c8",
        artifact,
        hash,
        name: "reference.txt",
        mediaType: "text/plain",
        size: 9,
        considered: true,
      };
      const action = {
        artifact,
        file: file.id,
        person: "ana",
        action: "attached" as const,
        at: "2026-12-09T10:00:00.000Z",
        flowRun: null,
        stepIndex: null,
        version: null,
      };
      const operation = {
        artifact,
        person: "ana",
        id: "request-1",
        fingerprint: "fingerprint",
        result: { id: file.id },
      };
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, artifact, [
          {
            kind: "insert-artifact",
            id: artifact,
            createdBy: "ana",
            createdAt: action.at,
          },
          { kind: "put-library-file", artifact, file, revision: 1 },
        ]);
        await h.store.addLibraryAction(tx, action);
        await h.store.addLibraryOperation(tx, operation);
        return commit(null);
      });
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, artifact, [
          {
            kind: "put-library-file",
            artifact,
            file: { ...file, considered: false },
            revision: 2,
          },
        ]);
        await h.store.addLibraryAction(tx, {
          ...action,
          action: "disregarded",
        });
        await h.store.addLibraryOperation(tx, {
          ...operation,
          id: "request-2",
        });
        return rollback(null);
      });
      const loaded = await h.store.transaction(async (tx) =>
        rollback({
          actions: await h.store.libraryActions(tx, artifact),
          operation: await h.store.libraryOperation(
            tx,
            artifact,
            "ana",
            "request-1",
          ),
          otherPerson: await h.store.libraryOperation(
            tx,
            artifact,
            "bea",
            "request-1",
          ),
          rolledBack: await h.store.libraryOperation(
            tx,
            artifact,
            "ana",
            "request-2",
          ),
          library: (await h.store.loadArtifact(tx, artifact, false))?.library,
        }),
      );
      expect(loaded).toEqual({
        actions: [action],
        operation,
        otherPerson: null,
        rolledBack: null,
        library: { files: [file], revision: 1 },
      });
    });

    test("content written inside a rolled-back transaction is not retained", async () => {
      const h = await setup();
      const bytes = new TextEncoder().encode("transactional content");
      const hash = await h.store.transaction(async (tx) =>
        rollback(await h.store.storeContent(tx, bytes)),
      );
      expect(await h.hasContent(hash)).toBe(false);
      await h.store.transaction(async (tx) => {
        expect(await h.store.storeContent(tx, bytes)).toBe(hash);
        return commit(null);
      });
      expect(await h.hasContent(hash)).toBe(true);
    });

    test("library changes keep file identity and roll back together", async () => {
      const h = await setup();
      const artifact = "a1d93f0c-7454-4c65-858a-cb7b32955d84";
      const hash = await h.hashOf("reference");
      const file = {
        id: "589d7b1a-8f06-4a77-89d5-680319a094c8",
        artifact,
        hash,
        name: "reference.txt",
        mediaType: "text/plain",
        size: 9,
        considered: true,
      };
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, artifact, [
          {
            kind: "insert-artifact",
            id: artifact,
            createdBy: "ana",
            createdAt: "2026-12-09T10:00:00Z",
          },
          { kind: "put-library-file", artifact, file, revision: 1 },
        ]);
        return commit(null);
      });
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, artifact, [
          {
            kind: "put-library-file",
            artifact,
            file: { ...file, considered: false },
            revision: 2,
          },
        ]);
        return rollback(null);
      });
      const loaded = await h.store.transaction(async (tx) =>
        rollback(await h.store.loadArtifact(tx, artifact, false)),
      );
      expect(loaded?.library).toEqual({ files: [file], revision: 1 });
    });

    test("bounded candidates use creation order and cursor without full histories", async () => {
      const h = await setup();
      const ids = [
        "00000000-0000-4000-8000-000000000001",
        "00000000-0000-4000-8000-000000000002",
      ];
      for (const id of ids) {
        await h.store.transaction(async (tx) => {
          await h.store.apply(tx, id, [
            {
              kind: "insert-artifact",
              id,
              createdBy: "ana",
              createdAt: "2026-12-09T10:00:00.123456Z",
            },
          ]);
          return commit(null);
        });
      }
      const filters = {
        archive: "active" as const,
        flow: null,
        step: null,
        needsMe: false,
        updatedSince: null,
      };
      const first = await h.store.transaction(async (tx) =>
        rollback(
          await h.store.listCandidates(tx, {
            filters,
            position: null,
            person: "ana",
            limit: 1,
          }),
        ),
      );
      expect(first.map((item) => item.summary.id)).toEqual([ids[0]]);
      const second = await h.store.transaction(async (tx) =>
        rollback(
          await h.store.listCandidates(tx, {
            filters,
            position: first[0]?.position ?? null,
            person: "ana",
            limit: 1,
          }),
        ),
      );
      expect(second.map((item) => item.summary.id)).toEqual([ids[1]]);
    });
    test("candidate cursor preserves distinct microsecond timestamps", async () => {
      const h = await setup();
      const ids = [
        "00000000-0000-4000-8000-000000000001",
        "00000000-0000-4000-8000-000000000002",
      ];
      for (const [index, id] of ids.entries()) {
        await h.store.transaction(async (tx) => {
          await h.store.apply(tx, id, [
            {
              kind: "insert-artifact",
              id,
              createdBy: "ana",
              createdAt: `2026-12-09T10:00:00.12345${index}Z`,
            },
          ]);
          return commit(null);
        });
      }
      const filters = {
        archive: "active" as const,
        flow: null,
        step: null,
        needsMe: false,
        updatedSince: null,
      };
      const first = await h.store.transaction(async (tx) =>
        rollback(
          await h.store.listCandidates(tx, {
            filters,
            position: null,
            person: "ana",
            limit: 1,
          }),
        ),
      );
      expect(first[0]?.summary.id).toBe(ids[1]);
      const second = await h.store.transaction(async (tx) =>
        rollback(
          await h.store.listCandidates(tx, {
            filters,
            position: first[0]?.position ?? null,
            person: "ana",
            limit: 1,
          }),
        ),
      );
      expect(second[0]?.summary.id).toBe(ids[0]);
    });
    test("collection revision advances only on commit", async () => {
      const h = await setup();
      const id = "00000000-0000-4000-8000-000000000001";
      const before = await h.store.collectionRevision();
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, id, [
          {
            kind: "insert-artifact",
            id,
            createdBy: "ana",
            createdAt: "2026-12-09T10:00:00Z",
          },
        ]);
        return rollback(null);
      });
      expect(await h.store.collectionRevision()).toBe(before);
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, id, [
          {
            kind: "insert-artifact",
            id,
            createdBy: "ana",
            createdAt: "2026-12-09T10:00:00Z",
          },
        ]);
        return commit(null);
      });
      expect(await h.store.collectionRevision()).toBe(before + 1);
    });
    test("title and archive changes advance collection revision on commit", async () => {
      const h = await setup();
      const id = "00000000-0000-4000-8000-000000000001";
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, id, [
          {
            kind: "insert-artifact",
            id,
            createdBy: "ana",
            createdAt: "2026-12-09T10:00:00Z",
          },
        ]);
        return commit(null);
      });
      let revision = await h.store.collectionRevision();
      const changes = [
        {
          kind: "set-artifact-title" as const,
          artifact: id,
          title: "A",
          human: true,
        },
        {
          kind: "set-artifact-archived" as const,
          artifact: id,
          archivedAt: "2026-12-10T00:00:00Z",
          by: "ana",
        },
        {
          kind: "set-artifact-archived" as const,
          artifact: id,
          archivedAt: null,
          by: null,
        },
      ];
      for (const change of changes) {
        await h.store.transaction(async (tx) => {
          await h.store.apply(tx, id, [change]);
          return rollback(null);
        });
        expect(await h.store.collectionRevision()).toBe(revision);
        await h.store.transaction(async (tx) => {
          await h.store.apply(tx, id, [change]);
          return commit(null);
        });
        expect(await h.store.collectionRevision()).toBe(++revision);
      }
    });
    test("concurrent artifact writers preserve both collection revisions", async () => {
      const h = await setup();
      const before = await h.store.collectionRevision();
      const startedAt = performance.now();
      const ids = [
        "00000000-0000-4000-8000-000000000001",
        "00000000-0000-4000-8000-000000000002",
      ];
      await Promise.all(
        ids.map((id) =>
          h.store.transaction(async (tx) => {
            await h.store.apply(tx, id, [
              {
                kind: "insert-artifact",
                id,
                createdBy: "ana",
                createdAt: "2026-12-09T10:00:00Z",
              },
            ]);
            return commit(null);
          }),
        ),
      );
      expect(await h.store.collectionRevision()).toBe(before + 2);
      console.info(
        `StudioStore ${name}: two concurrent artifact writes in ${(performance.now() - startedAt).toFixed(1)} ms`,
      );
    });
    test("an artifact without work or pending facts is idle", async () => {
      const h = await setup();
      const id = "00000000-0000-4000-8000-000000000099";
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, id, [
          {
            kind: "insert-artifact",
            id,
            createdBy: "ana",
            createdAt: "2026-12-09T10:00:00.000Z",
          },
        ]);
        return commit(null);
      });
      expect(
        await h.store.transaction(async (tx) =>
          rollback(await h.store.hasOngoingWork(tx, id)),
        ),
      ).toBe(false);
    });

    test("queued work blocks only its own artifact", async () => {
      const h = await setup();
      const artifact = "00000000-0000-4000-8000-000000000098";
      await h.seedWork(artifact);
      const result = await h.store.transaction(async (tx) =>
        rollback({
          busy: await h.store.hasOngoingWork(tx, artifact),
          other: await h.store.hasOngoingWork(
            tx,
            "00000000-0000-4000-8000-000000000097",
          ),
        }),
      );
      expect(result).toEqual({ busy: true, other: false });
    });

    for (const [type, reader] of [
      ["run.attempt-ended", "studio"],
      ["run.pull-request-ready", "studio-artifact-events"],
      ["flow-run.finished", "orchestrator"],
      ["execution-run.restart-requested", "orchestrator"],
    ]) {
      test(`${type} blocks until ${reader} consumes it`, async () => {
        const h = await setup();
        const artifact = "00000000-0000-4000-8000-000000000098";
        const consume = await h.seedPending(
          artifact,
          type as string,
          reader as string,
        );
        const busy = () =>
          h.store.transaction(async (tx) =>
            rollback(await h.store.hasOngoingWork(tx, artifact)),
          );
        expect(await busy()).toBe(true);
        await consume();
        expect(await busy()).toBe(false);
      });
    }

    test("a locked reader sees the human title committed by a preceding writer", async () => {
      const h = await setup();
      const id = "00000000-0000-4000-8000-000000000001";
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, id, [
          {
            kind: "insert-artifact",
            id,
            createdBy: "ana",
            createdAt: "2026-12-09T10:00:00Z",
          },
        ]);
        return commit(null);
      });
      let unlock = () => {};
      let signal = () => {};
      const held = new Promise<void>((resolve) => {
        signal = resolve;
      });
      const release = new Promise<void>((resolve) => {
        unlock = resolve;
      });
      const writer = h.store.transaction(async (tx) => {
        await h.store.loadArtifact(tx, id, true);
        await h.store.apply(tx, id, [
          {
            kind: "set-artifact-title",
            artifact: id,
            title: "Mine",
            human: true,
          },
        ]);
        signal();
        await release;
        return commit(null);
      });
      await held;
      const reader = h.store.transaction(async (tx) =>
        rollback(await h.store.loadArtifact(tx, id, true)),
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
      unlock();
      await writer;
      expect(await reader).toMatchObject({
        title: "Mine",
        titleEditedByPerson: true,
      });
    });
    test("persists artifact title and rolls back a later edit", async () => {
      const h = await setup();
      const id = "00000000-0000-4000-8000-000000000001";
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, id, [
          {
            kind: "insert-artifact",
            id,
            createdBy: "ana",
            createdAt: "2026-12-09T10:00:00Z",
          },
          {
            kind: "set-artifact-title",
            artifact: id,
            title: "Idea",
            human: true,
          },
        ]);
        return commit(null);
      });
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, id, [
          {
            kind: "set-artifact-title",
            artifact: id,
            title: "Rolled back",
            human: true,
          },
        ]);
        return rollback(null);
      });
      const artifact = await h.store.transaction(async (tx) =>
        rollback(await h.store.loadArtifact(tx, id, false)),
      );
      expect(artifact).toMatchObject({
        title: "Idea",
        titleEditedByPerson: true,
      });
    });
    /** Applies one decision in a transaction and answers the artifact after it. */
    const step = async (
      h: StudioStoreHarness<Tx>,
      before: Artifact | null,
      id: string,
      decided: Decided,
    ) => {
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, id, decided.changes);
        return commit(null);
      });
      return applyChanges(
        before ?? {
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
        decided.changes,
      );
    };

    const load = (h: StudioStoreHarness<Tx>, id: string) =>
      h.store.transaction(async (tx) =>
        rollback(await h.store.loadArtifact(tx, id, false)),
      );

    test("generated history commits and rolls back with the round snapshot", async () => {
      const h = await setup();
      const started = ok(
        startFlowRun(
          { artifact: null, flow: review, person: "ana" },
          context(),
        ),
      );
      await step(h, null, started.artifact, started);
      const hash = await h.hashOf("reference");
      const file = {
        id: "589d7b1a-8f06-4a77-89d5-680319a094c8",
        artifact: started.artifact,
        hash,
        name: "reference.txt",
        mediaType: "text/plain",
        size: 9,
        considered: true,
      };
      const round = {
        id: "2df7a540-9bc6-4c16-a17f-0f41916a7f11",
        stepIndex: 0,
        kind: "start" as const,
        state: "writing" as const,
        attemptsUsed: 0,
        createdAt: "2026-12-09T10:00:00.000Z",
        generationFiles: [file],
        versionManifests: [],
        items: [],
      };
      const action = {
        artifact: started.artifact,
        file: file.id,
        at: round.createdAt,
        person: null,
        action: "added" as const,
        round: round.id,
        flowRun: started.flowRun,
        stepIndex: 0,
        version: 1,
      };
      const changes: import("../domain/run.ts").Change[] = [
        {
          kind: "put-library-file",
          artifact: started.artifact,
          file,
          revision: 1,
        },
        { kind: "insert-round", flowRun: started.flowRun, round },
        { kind: "add-library-action", action },
      ];
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, started.artifact, changes);
        return rollback(null);
      });
      expect((await load(h, started.artifact))?.library.files).toEqual([]);
      await h.store.transaction(async (tx) => {
        expect(await h.store.libraryActions(tx, started.artifact)).toEqual([]);
        await h.store.apply(tx, started.artifact, changes);
        return commit(null);
      });
      const saved = await load(h, started.artifact);
      expect(saved?.runs[0]?.rounds.at(-1)?.generationFiles).toEqual([file]);
      expect(saved?.runs[0]?.rounds.at(-1)?.versionManifests).toEqual([]);
      expect(
        await h.store.transaction(async (tx) =>
          rollback(await h.store.libraryActions(tx, started.artifact)),
        ),
      ).toEqual([action]);
    });

    test("a changed selection makes the prior reaction no longer satisfy needs-me", async () => {
      const h = await setup();
      const flow = {
        ...review,
        steps: review.steps.map((item) => ({
          ...item,
          fields: item.fields.map((field) => ({ ...field, readOnly: true })),
        })),
      };
      const started = ok(
        startFlowRun({ artifact: null, flow, person: "ana" }, context()),
      );
      let artifact = await step(h, null, started.artifact, started);
      artifact = await step(
        h,
        artifact,
        artifact.id,
        ok(
          react(
            artifact,
            {
              flowRun: started.flowRun,
              step: "spec",
              version: 1,
              person: "ana",
              kind: "approve",
              roles: ["product"],
            },
            context(),
          ),
        ),
      );
      const filters: ListFilters = {
        archive: "active",
        flow: "review",
        step: "spec",
        needsMe: true,
        updatedSince: null,
      };
      const candidate = () =>
        h.store.transaction(async (tx) =>
          rollback(
            await h.store.listCandidates(tx, {
              filters,
              position: null,
              person: "ana",
              limit: 100,
            }),
          ),
        );
      expect((await candidate())[0]?.reacted).toBe(true);
      const hash = await h.hashOf("reference");
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, artifact.id, [
          {
            kind: "put-library-file",
            artifact: artifact.id,
            revision: 1,
            file: {
              id: "589d7b1a-8f06-4a77-89d5-680319a094c8",
              artifact: artifact.id,
              hash,
              name: "reference.txt",
              mediaType: "text/plain",
              size: 9,
              considered: true,
            },
          },
        ]);
        return commit(null);
      });
      expect((await candidate())[0]?.reacted).toBe(false);
    });

    test("candidate filters and current inputs agree across adapters", async () => {
      const h = await setup();
      const started = ok(
        startFlowRun({ artifact: null, flow: idea, person: "ana" }, context()),
      );
      let artifact = await step(h, null, started.artifact, started);
      const filters: ListFilters = {
        archive: "active",
        flow: "idea",
        step: "describe",
        needsMe: true,
        updatedSince: null,
      };
      const candidates = (f: ListFilters, person = "ana") =>
        h.store.transaction(async (tx) =>
          rollback(
            await h.store.listCandidates(tx, {
              filters: f,
              position: null,
              person,
              limit: 100,
            }),
          ),
        );
      const initial = await candidates(filters);
      expect(initial).toHaveLength(1);
      expect(initial[0]).toMatchObject({
        summary: {
          id: artifact.id,
          flowRun: {
            flow: { id: "idea", name: "Idea" },
            step: { id: "describe", state: "open", version: 1 },
          },
        },
        reacted: false,
        actionAvailable: true,
      });
      const at = {
        flowRun: started.flowRun,
        step: "describe",
        version: 1,
        person: "ana",
      };
      artifact = await step(
        h,
        artifact,
        artifact.id,
        ok(
          saveInput(
            artifact,
            { ...at, field: "idea", value: "private value" },
            context(),
          ),
        ),
      );
      artifact = await step(
        h,
        artifact,
        artifact.id,
        ok(
          react(
            artifact,
            { ...at, kind: "request-revision", roles: ["product"] },
            context(),
          ),
        ),
      );
      const reacted = await candidates(filters);
      expect(reacted[0]).toMatchObject({
        reacted: true,
        summary: { flowRun: { step: { state: "writing" } } },
      });
      expect((await candidates(filters, "bea"))[0]?.reacted).toBe(false);
      const cutoff = reacted[0]?.summary.updatedAt;
      if (cutoff === undefined) throw new Error("missing update time");
      expect(
        await candidates({ ...filters, updatedSince: cutoff }),
      ).toHaveLength(1);
      const finished = [
        {
          kind: "set-flow-run" as const,
          id: started.flowRun,
          state: "finished" as const,
          currentStep: 0,
          finishedAt: "2026-12-10T00:00:00Z",
        },
        {
          kind: "set-artifact-run" as const,
          artifact: artifact.id,
          flowRun: null,
        },
      ];
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, artifact.id, finished);
        return commit(null);
      });
      artifact = applyChanges(artifact, finished);
      const next = ok(
        startFlowRun({ artifact, flow: review, person: "ana" }, context()),
      );
      await step(h, artifact, artifact.id, next);
      expect(await candidates(filters)).toEqual([]);
      const latest = await candidates({
        ...filters,
        flow: "review",
        step: "spec",
      });
      expect(latest[0]).toMatchObject({
        summary: {
          flowRun: {
            flow: { id: "review", name: "Review" },
            step: { id: "spec" },
          },
        },
        requiredRoles: ["product", "engineering"],
      });
      expect(JSON.stringify(latest)).not.toContain("private value");
    });

    test("tags and finished flow runs persist, list and filter across adapters", async () => {
      const h = await setup();
      const plan = flowOf({
        ...reviewYaml,
        id: "plan",
        name: "Plan",
        tags: ["long-term-plan", "draft"],
        steps: [
          {
            ...reviewYaml.steps[0],
            skills: undefined,
            rule: { minPeople: 1 },
            tags: { apply: ["approved"], remove: ["draft"] },
          },
        ],
      });
      const ship = flowOf({
        ...reviewYaml,
        id: "ship",
        name: "Ship",
        tags: ["hotfix"],
      });
      const started = ok(
        startFlowRun({ artifact: null, flow: plan, person: "ana" }, context()),
      );
      let artifact = await step(h, null, started.artifact, started);
      expect((await load(h, artifact.id))?.tags).toEqual([
        "draft",
        "long-term-plan",
      ]);
      artifact = await step(
        h,
        artifact,
        artifact.id,
        ok(
          react(
            artifact,
            {
              flowRun: started.flowRun,
              step: "spec",
              version: 1,
              person: "ana",
              kind: "approve",
              roles: ["product"],
            },
            context("2026-12-09T12:00:00.000Z"),
          ),
        ),
      );
      expect(artifact.tags).toEqual(["approved", "long-term-plan"]);
      expect(normalized(await load(h, artifact.id))).toEqual(
        normalized(artifact),
      );
      const shipped = ok(
        startFlowRun({ artifact, flow: ship, person: "ana" }, context()),
      );
      artifact = await step(h, artifact, artifact.id, shipped);
      const other = ok(
        startFlowRun({ artifact: null, flow: idea, person: "ana" }, context()),
      );
      await step(h, null, other.artifact, other);
      const filters: ListFilters = {
        archive: "active",
        flow: null,
        step: null,
        needsMe: false,
        updatedSince: null,
      };
      const candidates = (f: Partial<ListFilters>) =>
        h.store.transaction(async (tx) =>
          rollback(
            await h.store.listCandidates(tx, {
              filters: { ...filters, ...f },
              position: null,
              person: "ana",
              limit: 100,
            }),
          ),
        );
      const all = await candidates({});
      expect(
        all.find((c) => c.summary.id === artifact.id)?.summary,
      ).toMatchObject({
        tags: ["approved", "hotfix", "long-term-plan"],
        flowRun: {
          id: shipped.flowRun,
          flow: { id: "ship", name: "Ship", version: 1 },
          state: "running",
        },
        finishedFlowRuns: [
          {
            id: started.flowRun,
            flow: { id: "plan", name: "Plan", version: 1 },
            finishedAt: "2026-12-09T12:00:00.000Z",
          },
        ],
      });
      expect(
        all.find((c) => c.summary.id === other.artifact)?.summary,
      ).toMatchObject({ tags: [], finishedFlowRuns: [] });
      const ids = async (f: Partial<ListFilters>) =>
        (await candidates(f)).map((c) => c.summary.id);
      expect(await ids({ tag: "hotfix" })).toEqual([artifact.id]);
      expect(await ids({ tag: "draft" })).toEqual([]);
      expect(await ids({ finishedFlow: "plan" })).toEqual([artifact.id]);
      expect(await ids({ finishedFlow: "ship" })).toEqual([]);
      expect(await ids({ flow: "plan" })).toEqual([]);
      expect(
        await ids({ flow: "ship", tag: "approved", finishedFlow: "plan" }),
      ).toEqual([artifact.id]);
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, artifact.id, [
          { kind: "set-artifact-tags", artifact: artifact.id, tags: ["x"] },
        ]);
        return rollback(null);
      });
      expect((await load(h, artifact.id))?.tags).toEqual([
        "approved",
        "hotfix",
        "long-term-plan",
      ]);
    });

    /** The idea flow through its form and the first round's valid result. */
    async function story(h: StudioStoreHarness<Tx>) {
      const ctx: Context = context();
      const started = ok(
        startFlowRun({ artifact: null, flow: idea, person: "ana" }, ctx),
      );
      let artifact = await step(h, null, started.artifact, started);
      const at = {
        flowRun: started.flowRun,
        step: "describe",
        version: 1,
        person: "ana",
      };
      const saved = ok(
        saveInput(
          artifact,
          { ...at, field: "idea", value: "Faster checkout" },
          context(),
        ),
      );
      artifact = await step(h, artifact, artifact.id, saved);
      const commented = ok(
        addComment(
          artifact,
          {
            ...at,
            field: "idea",
            text: "Nice",
            anchor: { data: { point: [0, 0.5], note: "🖼" } },
          },
          context(),
        ),
      );
      artifact = await step(h, artifact, artifact.id, commented);
      const reacted = ok(
        react(
          artifact,
          { ...at, kind: "request-revision", roles: ["product"] },
          context(),
        ),
      );
      artifact = await step(h, artifact, artifact.id, reacted);
      const formWork = reacted.work[0]?.event.id as string;
      const formFields = JSON.stringify({
        fields: [
          {
            name: "idea",
            component: "textarea",
            props: { label: "What is the idea?" },
            readOnly: true,
            required: true,
            value: "Faster checkout",
          },
          {
            name: "disclosure",
            component: "disclosure",
            props: {},
            readOnly: true,
            required: false,
            value: null,
          },
        ],
      });
      const formRecorded = recordAttemptEnd(
        artifact,
        {
          workItem: formWork,
          item: "completed",
          attempt: 1,
          files: [
            {
              path: "fields.json",
              hash: await h.hashOf(formFields),
              size: formFields.length,
            },
          ],
          ran: null,
          attempts: [],
        },
        { missing: [], fields: { parsed: JSON.parse(formFields) } },
        {
          ...context(),
          catalog: {
            components: {
              ...catalog.components,
              disclosure: {
                description: "An explicit null value",
                value: "value",
                props: { value: { schema: { type: "null" } } },
              },
            },
          },
        },
      );
      artifact = await step(h, artifact, artifact.id, formRecorded);
      const approved = ok(
        react(
          artifact,
          { ...at, version: 2, kind: "approve", roles: ["product"] },
          context(),
        ),
      );
      artifact = await step(h, artifact, artifact.id, approved);
      const workItem = approved.work[0]?.event.id as string;
      const taken = recordAttemptStart(artifact, {
        workItem,
        attempt: 2,
        runner: "runner-b",
      });
      expect(taken.changes).toHaveLength(1);
      artifact = await step(h, artifact, artifact.id, taken);
      expect(
        normalized(await load(h, artifact.id))?.runs[0]?.rounds[1]?.items[0],
      ).toMatchObject({ attempt: 2, runner: "runner-b" });
      const fields = JSON.stringify({
        fields: [
          {
            name: "problem",
            component: "textarea",
            props: { label: "Problem" },
            readOnly: true,
            required: true,
            value: "Slow",
          },
          {
            name: "audience",
            component: "textarea",
            props: { label: "Audience" },
            readOnly: true,
            required: true,
            value: "Buyers",
          },
          {
            name: "which",
            component: "text",
            props: { label: "Which page?" },
            readOnly: false,
            required: true,
          },
        ],
      });
      const recorded = recordAttemptEnd(
        artifact,
        {
          workItem,
          item: "completed",
          attempt: 2,
          files: [
            {
              path: "fields.json",
              hash: await h.hashOf(fields),
              size: fields.length,
            },
          ],
          ran: {
            model: "opencode-go/claude-haiku-5-5",
            thinking: null,
            fallback: "rate-limit",
          },
          attempts: [],
        },
        { missing: [], fields: { parsed: JSON.parse(fields) } },
        context(),
      );
      artifact = await step(h, artifact, artifact.id, recorded);
      return { artifact, workItem, flowRun: started.flowRun };
    }

    test("an artifact reads back as its changes describe it, through a whole story", async () => {
      const h = await setup();
      const { artifact } = await story(h);
      expect(normalized(await load(h, artifact.id))).toEqual(
        normalized(artifact),
      );
      expect(artifact.runs[0]?.steps[1]?.state).toBe("open");
      expect(artifact.runs[0]?.versions[1]?.fields).toContainEqual({
        name: "disclosure",
        component: "disclosure",
        props: {},
        readOnly: true,
        required: false,
        value: null,
        valueType: { schema: { type: "null" } },
      });
    });

    test("a reopening reads back as its changes describe it: the new run, its copies and the superseded run", async () => {
      const h = await setup();
      const { artifact, flowRun } = await story(h);
      const reopened = ok(
        reopenStep(
          artifact,
          {
            flowRun,
            step: "describe",
            person: "bea",
            roles: ["engineering"],
            reopenRoles: ["engineering"],
            hold: { frozen: false, going: null },
            reason: "The idea is two ideas",
          },
          { ...context(), ids: [...context().ids, ...context().ids] },
        ),
      );
      const after = await step(h, artifact, artifact.id, reopened);
      const loaded = normalized(await load(h, artifact.id));
      expect(loaded).toEqual(normalized(after));
      expect(loaded?.currentFlowRun).toBe(reopened.flowRun);
      expect(loaded?.runs.map((run) => [run.state, run.reopened])).toEqual([
        ["superseded", null],
        ["running", { flowRun, step: 0, reason: "The idea is two ideas" }],
      ]);
      expect(loaded?.runs[1]?.versions.length).toBe(
        loaded?.runs[0]?.versions.length,
      );
    });

    test("the execution hold follows the facts the Orchestrator has not read", async () => {
      const h = await setup();
      const artifact = "00000000-0000-4000-8000-000000000096";
      const hold = () =>
        h.store.transaction(async (tx) =>
          rollback(await h.store.executionHold(tx, artifact)),
        );
      expect(await hold()).toEqual({ frozen: false, going: null });
      const consume = await h.seedPending(
        artifact,
        "flow-run.finished",
        "orchestrator",
      );
      expect((await hold()).going).toContain("has not yet read");
      await consume();
      expect(await hold()).toEqual({ frozen: false, going: null });
    });

    test("a version keeps what ran, and a version no round wrote keeps null", async () => {
      const h = await setup();
      const { artifact } = await story(h);
      const versions = (await load(h, artifact.id))?.runs[0]?.versions ?? [];
      expect(versions.map((v) => [v.stepIndex, v.ran])).toEqual([
        [0, null],
        [0, null],
        [
          1,
          {
            model: "opencode-go/claude-haiku-5-5",
            thinking: null,
            fallback: "rate-limit",
          },
        ],
      ]);
    });

    test("a flow run and a round's work item lead to their artifact", async () => {
      const h = await setup();
      const { artifact, workItem, flowRun } = await story(h);
      const found = await h.store.transaction(async (tx) =>
        rollback({
          run: await h.store.artifactOfFlowRun(tx, flowRun),
          item: await h.store.artifactOfWorkItem(tx, workItem),
          noRun: await h.store.artifactOfFlowRun(
            tx,
            "00000000-0000-4000-8000-00000000ffff",
          ),
          noItem: await h.store.artifactOfWorkItem(
            tx,
            "00000000-0000-4000-8000-00000000ffff",
          ),
        }),
      );
      expect(found).toEqual({
        run: artifact.id,
        item: artifact.id,
        noRun: null,
        noItem: null,
      });
    });

    test("a rolled back change leaves nothing", async () => {
      const h = await setup();
      const started = ok(
        startFlowRun({ artifact: null, flow: idea, person: "ana" }, context()),
      );
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, started.artifact, started.changes);
        return rollback(null);
      });
      expect(await load(h, started.artifact)).toBeNull();
      expect(await h.store.revision(started.artifact)).toBeNull();
    });

    test("every applied decision moves the revision once", async () => {
      const h = await setup();
      const { artifact } = await story(h);
      expect(await h.store.revision(artifact.id)).toBe(8);
    });

    test("artifacts are listed, the newest first", async () => {
      const h = await setup();
      const first = ok(
        startFlowRun(
          { artifact: null, flow: idea, person: "ana" },
          context("2026-12-08T10:00:00.000Z"),
        ),
      );
      const second = ok(
        startFlowRun(
          { artifact: null, flow: idea, person: "caio" },
          context("2026-12-08T11:00:00.000Z"),
        ),
      );
      await step(h, null, first.artifact, first);
      await step(h, null, second.artifact, second);
      const listed = await h.store.transaction(async (tx) =>
        rollback(await h.store.listArtifacts(tx, false)),
      );
      expect(listed.map((a) => a.id)).toEqual([
        second.artifact,
        first.artifact,
      ]);
    });

    test("an archived artifact is listed only with the archived, loads by id, and comes back", async () => {
      const h = await setup();
      const active = "00000000-0000-4000-8000-000000000011";
      const old = "00000000-0000-4000-8000-000000000012";
      for (const [id, at] of [
        [active, "2026-12-09T10:00:00.000Z"],
        [old, "2026-12-09T11:00:00.000Z"],
      ] as const)
        await h.store.transaction(async (tx) => {
          await h.store.apply(tx, id, [
            { kind: "insert-artifact", id, createdBy: "ana", createdAt: at },
          ]);
          return commit(null);
        });
      const archivedAt = "2026-12-10T12:00:00.000Z";
      await h.store.transaction(async (tx) => {
        await h.store.loadArtifact(tx, old, true);
        await h.store.apply(tx, old, [
          {
            kind: "set-artifact-archived",
            artifact: old,
            archivedAt,
            by: "caio",
          },
        ]);
        return commit(null);
      });
      expect(await h.store.revision(old)).toBe(2);
      const list = (archived: boolean) =>
        h.store.transaction(async (tx) =>
          rollback(
            (await h.store.listArtifacts(tx, archived)).map((a) => a.id),
          ),
        );
      expect(await list(false)).toEqual([active]);
      expect(await list(true)).toEqual([old]);
      const loaded = await h.store.transaction(async (tx) =>
        rollback(await h.store.loadArtifact(tx, old, false)),
      );
      expect(loaded).toEqual({
        id: old,
        createdBy: "ana",
        createdAt: "2026-12-09T11:00:00.000Z",
        title: null,
        titleEditedByPerson: false,
        tags: [],
        currentFlowRun: null,
        archivedAt,
        archivedBy: "caio",
        library: { files: [], revision: 0 },
        runs: [],
      });
      await h.store.transaction(async (tx) => {
        await h.store.apply(tx, old, [
          {
            kind: "set-artifact-archived",
            artifact: old,
            archivedAt: null,
            by: null,
          },
        ]);
        return commit(null);
      });
      expect(await list(false)).toEqual([old, active]);
      expect(await list(true)).toEqual([]);
    });

    test("a session token signs its person in until it expires", async () => {
      const h = await setup();
      const token = "ab".repeat(32);
      await h.store.createSession(token, "ana", "2026-12-08T13:00:00.000Z");
      expect(
        await h.store.personOfToken(token, "2026-12-08T12:59:59.000Z"),
      ).toBe("ana");
      expect(
        await h.store.personOfToken(token, "2026-12-08T13:00:00.000Z"),
      ).toBeNull();
      expect(
        await h.store.personOfToken(
          "cd".repeat(32),
          "2026-12-08T12:00:00.000Z",
        ),
      ).toBeNull();
    });

    test("ending one token leaves the person's other tokens and other people alone", async () => {
      const h = await setup();
      const one = "aa".repeat(32);
      const other = "bb".repeat(32);
      const bob = "cc".repeat(32);
      for (const [token, person] of [
        [one, "ana"],
        [other, "ana"],
        [bob, "bob"],
      ] as const)
        await h.store.createSession(token, person, "2026-12-08T13:00:00.000Z");
      await h.store.endSession(one, "2026-12-08T12:00:00.000Z");
      expect(
        await h.store.personOfToken(one, "2026-12-08T12:00:00.000Z"),
      ).toBeNull();
      expect(
        await h.store.personOfToken(other, "2026-12-08T12:00:00.000Z"),
      ).toBe("ana");
      expect(await h.store.personOfToken(bob, "2026-12-08T12:00:00.000Z")).toBe(
        "bob",
      );
    });

    test("ending a person's sessions ends only their tokens", async () => {
      const h = await setup();
      const ana = "ab".repeat(32);
      const bob = "cd".repeat(32);
      await h.store.createSession(ana, "ana", "2026-12-08T13:00:00.000Z");
      await h.store.createSession(bob, "bob", "2026-12-08T13:00:00.000Z");
      await h.store.endSessions("ana", "2026-12-08T12:00:00.000Z");
      expect(
        await h.store.personOfToken(ana, "2026-12-08T12:00:00.000Z"),
      ).toBeNull();
      expect(
        await h.store.personOfToken(ana, "2026-12-08T12:00:01.000Z"),
      ).toBeNull();
      expect(await h.store.personOfToken(bob, "2026-12-08T12:00:01.000Z")).toBe(
        "bob",
      );
      await h.store.createSession(
        "ef".repeat(32),
        "ana",
        "2026-12-08T13:00:00.000Z",
      );
      expect(
        await h.store.personOfToken(
          "ef".repeat(32),
          "2026-12-08T12:00:01.000Z",
        ),
      ).toBe("ana");
    });
  });
}
