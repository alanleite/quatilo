// The contract every OrchestratorStore passes: the fake and PostgreSQL. A
// run saved in a committed transaction loads back whole, its waiting work
// item maps to it, an artifact holds one run going or stopped, and the runs
// in their merge step are listed.
import { describe, expect, test } from "bun:test";
import { andThen, dispatch } from "../domain/decisions.ts";
import { queuedLaunch } from "../domain/managed-launch.ts";
import type { ExecutionRun } from "../domain/run.ts";
import type { OrchestratorStore } from "../ports.ts";
import { context, hashOf, started } from "./fixtures.ts";

const approval = {
  versions: [
    {
      name: "change-plan",
      flow: "change",
      step: "plan",
      flowRun: "fr-change",
      version: 1,
      files: [{ path: "fields.json", hash: hashOf(9) }],
    },
  ],
};

/** A run dispatched on its first step, waiting for its work item. */
export function dispatchedRun(artifact: string): ExecutionRun {
  return andThen(started(artifact, `fr-${artifact}`), (r) =>
    dispatch(
      r,
      {
        approval,
        setup: [],
        models: {
          model: "openrouter/vendor/model-a",
          fallback: { model: "openrouter/vendor/fallback" },
        },
      },
      context(),
      null,
    ),
  ).run;
}

export function orchestratorStoreContract<Tx>(
  name: string,
  setup: () => Promise<OrchestratorStore<Tx>>,
  seedArtifact: (id: string, archived: boolean) => Promise<void>,
) {
  describe(`OrchestratorStore contract: ${name}`, () => {
    const save = (
      store: OrchestratorStore<Tx>,
      run: ExecutionRun,
      commit = true,
    ) =>
      store.transaction(async (tx) => {
        await store.saveRun(tx, run);
        return { commit, result: null };
      });
    const read = <T>(store: OrchestratorStore<Tx>, f: (tx: Tx) => Promise<T>) =>
      store.transaction(async (tx) => ({ commit: false, result: await f(tx) }));

    test("checks archive state and refuses a missing artifact", async () => {
      const store = await setup();
      const active = "30f552b5-b6eb-4ff6-8a9a-df8d12347231";
      const archived = "1ada3d6d-65a0-4b1c-91b4-0c0ad6409f8d";
      const missing = "7e7d51d6-73ee-4a33-b2f6-ae29967ee392";
      await seedArtifact(active, false);
      await seedArtifact(archived, true);
      expect(
        await read(store, (tx) => store.isArtifactArchived(tx, active)),
      ).toBe(false);
      expect(
        await read(store, (tx) => store.isArtifactArchived(tx, archived)),
      ).toBe(true);
      expect(
        await read(store, (tx) => store.isArtifactArchived(tx, missing)),
      ).toBe(true);
    });

    test("launch history commits atomically and preserves order", async () => {
      const store = await setup();
      const launch = "ecdc595d-a698-4265-90a5-c563f1c30001";
      const events = ["02", "03"].map((suffix) => ({
        id: `ecdc595d-a698-4265-90a5-c563f1c300${suffix}`,
        type: "launch.action-observed",
        version: 1,
        time: "2026-12-12T12:00:00Z",
        producer: "orchestrator",
        actor: { kind: "component", id: "orchestrator" },
        artifact: "art-launch",
        payload: {
          launch,
          policyVersion: "v1",
          key: suffix,
          operationId: suffix,
          outcome: "confirmed",
        },
      }));
      await store.transaction(async (tx) => {
        await store.lockLaunch(tx, launch);
        await store.projectLaunch(
          tx,
          launch,
          events[0] as Record<string, unknown>,
        );
        return { commit: false, result: null };
      });
      expect(
        await read(store, (tx) => store.launchHistory(tx, launch)),
      ).toEqual([]);
      await store.transaction(async (tx) => {
        await store.lockLaunch(tx, launch);
        for (const event of events)
          await store.projectLaunch(tx, launch, event);
        return { commit: true, result: null };
      });
      expect(
        await read(store, (tx) => store.launchHistory(tx, launch)),
      ).toEqual(events);
      await expect(
        store.transaction(async (tx) => {
          await store.lockLaunch(tx, launch);
          await store.projectLaunch(tx, launch, {
            ...events[0],
            secret: "token",
          });
          return { commit: true, result: null };
        }),
      ).rejects.toThrow();
    });

    test("the managed launch projection preserves due state and rollback", async () => {
      const store = await setup();
      const execution = dispatchedRun("art-managed-launch");
      await save(store, execution);
      const initial = queuedLaunch({
        artifact: execution.artifact,
        launch: execution.id,
        execution: execution.execution.id,
        order: 21,
        now: execution.startedAt,
      });
      const launch = {
        ...initial,
        claimed: true,
        view: { ...initial.view, area: "checkout", stage: "starting" as const },
      };
      const write = (commit: boolean) =>
        store.transaction(async (tx) => {
          await store.saveManagedLaunch(tx, launch);
          return { commit, result: null };
        });
      await write(false);
      expect(
        await read(store, (tx) => store.managedLaunch(tx, execution.id)),
      ).toBeNull();
      await write(true);
      expect(
        await read(store, (tx) => store.managedLaunch(tx, execution.id)),
      ).toEqual(launch);
      const earlier = {
        ...dispatchedRun("art-managed-earlier"),
        id: "10000000-0000-4000-8000-000000000021",
      };
      await save(store, earlier);
      const queued = queuedLaunch({
        artifact: earlier.artifact,
        launch: earlier.id,
        execution: earlier.execution.id,
        order: 20,
        now: earlier.startedAt,
      });
      await store.transaction(async (tx) => {
        await store.saveManagedLaunch(tx, queued);
        return { commit: true, result: null };
      });
      expect(await read(store, (tx) => store.managedLaunches(tx))).toEqual([
        queued,
        launch,
      ]);
    });

    test("a saved run loads back whole, and its work item maps to it", async () => {
      const store = await setup();
      const original = dispatchedRun("art-store-1");
      const run = {
        ...original,
        starts: original.starts.map((start) => ({
          ...start,
          files: [{ path: "nested/file.txt", hash: hashOf(8), size: 12 }],
        })),
      };
      await save(store, run);
      expect(
        await read(store, (tx) => store.loadRun(tx, run.id, true)),
      ).toEqual(run);
      expect(
        await read(store, (tx) =>
          store.runOfWorkItem(tx, run.waiting as string),
        ),
      ).toBe(run.id);
      expect(
        await read(store, (tx) => store.holdingRun(tx, run.artifact)),
      ).toBe(run.id);
    });

    test("rollout identity, checked merge attempts and explicit merge policy survive a reload", async () => {
      const store = await setup();
      const original = dispatchedRun("art-store-rollout");
      const run: ExecutionRun = {
        ...original,
        execution: {
          ...original.execution,
          rollout: { flow: "change", step: "spec" },
        },
        rollout: {
          flowRun: "flow-run",
          flow: "change",
          step: "spec",
          version: 1,
          specHash: hashOf(7),
          rolloutHash: hashOf(8),
        },
        merge: {
          startedAt: "2026-12-12T12:00:00.000Z",
          reviewPausedAt: null,
          refusals: 0,
          observed: true,
          pulls: [
            {
              service: "api",
              repository: "company/api",
              number: 1,
              url: "https://example.test/pull/1",
              head: "abc",
              updateAskedAt: null,
              state: "merged",
              commit: "def",
              policy: { method: "squash", base: "main" },
              checked: {
                attempt: "attempt-1",
                head: "abc",
                generation: "generation",
                observed: [
                  { capability: "flags", data: { existence: "present" } },
                ],
              },
            },
          ],
        },
      };
      await save(store, run);
      expect(
        await read(store, (tx) => store.loadRun(tx, run.id, true)),
      ).toEqual(run);
    });

    test("a run keeps optional model overrides and preview ports across storage", async () => {
      const store = await setup();
      const run = dispatchedRun("art-store-models");
      const steps = run.execution.steps.map((step, index) => {
        if (step.kind !== "session") return step;
        const { model: _model, ...rest } = step;
        return index === 0
          ? { ...rest, thinking: "high", preview: [3000, 5173] }
          : rest;
      });
      const updated = {
        ...run,
        execution: {
          ...run.execution,
          steps,
        },
      };
      await save(store, updated);
      expect(
        await read(store, (tx) => store.loadRun(tx, run.id, false)),
      ).toEqual(updated);
    });

    test("a run keeps its execution's pull request title prefixes across storage", async () => {
      const store = await setup();
      const run = dispatchedRun("art-store-prefixes");
      const updated = {
        ...run,
        execution: {
          ...run.execution,
          pullRequest: { titlePrefixes: { feature: "feat:", hotfix: "fix:" } },
        },
      };
      await save(store, updated);
      expect(
        await read(store, (tx) => store.loadRun(tx, run.id, false)),
      ).toEqual(updated);
    });

    test("a run started again keeps its restart cause and notes across storage, and the earlier run stays as it was", async () => {
      const store = await setup();
      const earlier: ExecutionRun = {
        ...dispatchedRun("art-store-restart"),
        state: "cancelled",
        waiting: null,
      };
      await save(store, earlier);
      const again: ExecutionRun = {
        ...dispatchedRun("art-store-restart"),
        id: "10000000-0000-4000-8000-0000000000dd",
        cause: {
          kind: "restart",
          executionRun: earlier.id,
          by: "caio",
          fact: "10000000-0000-4000-8000-0000000000de",
        },
        notes: [
          { by: "caio", text: "First note." },
          { by: "dora", text: "Second note." },
        ],
      };
      await save(store, again);
      expect(
        await read(store, (tx) => store.loadRun(tx, again.id, false)),
      ).toEqual(again);
      expect(
        await read(store, (tx) => store.loadRun(tx, earlier.id, false)),
      ).toEqual(earlier);
      expect(
        await read(store, (tx) => store.holdingRun(tx, again.artifact)),
      ).toBe(again.id);
    });

    test("a rolled back save keeps nothing; unknown ids are null", async () => {
      const store = await setup();
      const run = dispatchedRun("art-store-2");
      await save(store, run, false);
      expect(
        await read(store, (tx) => store.loadRun(tx, run.id, false)),
      ).toBeNull();
      expect(
        await read(store, (tx) =>
          store.runOfWorkItem(tx, "10000000-0000-4000-8000-0000000000aa"),
        ),
      ).toBeNull();
      expect(
        await read(store, (tx) => store.holdingRun(tx, run.artifact)),
      ).toBeNull();
    });

    test("a saved change replaces the run; a cancelled run no longer holds the artifact", async () => {
      const store = await setup();
      const run = dispatchedRun("art-store-3");
      await save(store, run);
      const cancelled: ExecutionRun = {
        ...run,
        state: "cancelled",
        revision: 1,
      };
      await save(store, cancelled);
      expect(
        await read(store, (tx) => store.loadRun(tx, run.id, false)),
      ).toEqual(cancelled);
      expect(
        await read(store, (tx) => store.holdingRun(tx, run.artifact)),
      ).toBeNull();
      const next = dispatchedRun("art-store-3");
      await save(store, {
        ...next,
        id: "10000000-0000-4000-8000-0000000000bb",
      });
      expect(
        await read(store, (tx) => store.holdingRun(tx, run.artifact)),
      ).toBe("10000000-0000-4000-8000-0000000000bb");
    });

    test("a second run holding the same artifact is refused", async () => {
      const store = await setup();
      const run = dispatchedRun("art-store-4");
      await save(store, run);
      await expect(
        save(store, { ...run, id: "10000000-0000-4000-8000-0000000000cc" }),
      ).rejects.toThrow();
    });

    test("the runs going in their merge step are listed", async () => {
      const store = await setup();
      const run = dispatchedRun("art-store-5");
      const merging: ExecutionRun = {
        ...run,
        step: 2,
        waiting: null,
        merge: {
          startedAt: run.startedAt,
          reviewPausedAt: "2026-12-09T10:00:00.000Z",
          refusals: 0,
          observed: false,
          pulls: [],
        },
      };
      await save(store, merging);
      expect(
        await read(store, (tx) => store.loadRun(tx, run.id, false)),
      ).toEqual(merging);
      expect(await store.runsInMerge()).toContain(run.id);
      const held: ExecutionRun = {
        ...merging,
        state: "stopped",
        ended: {
          kind: "resource-check",
          reason: "resource unavailable",
          need: null,
        },
        endedAt: run.startedAt,
      };
      await save(store, held);
      expect(await store.runsInMerge()).toContain(run.id);
      await save(store, {
        ...held,
        ended: { kind: "external-merge", reason: "merge observed", need: null },
      });
      expect(await store.runsInMerge()).not.toContain(run.id);
      await save(store, { ...merging, state: "finished", revision: 1 });
      expect(await store.runsInMerge()).not.toContain(run.id);
    });

    test("followed pull requests are read only while no run of their artifact owns them, and stop on unfollow", async () => {
      const store = await setup();
      const run = dispatchedRun("art-store-6");
      await save(store, run);
      const write = (f: (tx: Tx) => Promise<void>) =>
        store.transaction(async (tx) => {
          await f(tx);
          return { commit: true, result: null };
        });
      const api = {
        artifact: run.artifact,
        service: "api",
        number: 3,
        url: "https://github.com/example/api/pull/3",
        executionRun: run.id,
        since: 10,
      };
      const web = { ...api, service: "web", number: 4, url: "w4", since: 11 };
      await write((tx) => store.followPullRequest(tx, web));
      await write((tx) => store.followPullRequest(tx, api));
      expect(await store.pullRequestsToRead()).toEqual([]);
      expect(
        await read(store, (tx) => store.followedPullRequest(tx, api)),
      ).toEqual(api);
      await save(store, { ...run, state: "finished", revision: 1 });
      expect(await store.pullRequestsToRead()).toEqual([api, web]);
      const later = {
        ...dispatchedRun("art-store-6"),
        id: "10000000-0000-4000-8000-0000000000dd",
      };
      await save(store, later);
      const moved = { ...api, url: "moved", executionRun: later.id, since: 20 };
      await write((tx) => store.followPullRequest(tx, moved));
      expect(await store.pullRequestsToRead()).toEqual([]);
      await save(store, { ...later, state: "cancelled", revision: 1 });
      expect(await store.pullRequestsToRead()).toEqual([web, moved]);
      await write((tx) => store.unfollowPullRequest(tx, moved, 15));
      expect(
        await read(store, (tx) => store.followedPullRequest(tx, moved)),
      ).toEqual(moved);
      await write((tx) => store.unfollowPullRequest(tx, moved, 21));
      await write((tx) => store.unfollowPullRequest(tx, web));
      await write((tx) => store.unfollowPullRequest(tx, web));
      expect(
        await read(store, (tx) => store.followedPullRequest(tx, web)),
      ).toBeNull();
      expect(await store.pullRequestsToRead()).toEqual([]);
    });
  });
}
