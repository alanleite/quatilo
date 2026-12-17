// The in-memory OrchestratorStore, on the shared fake database.

import { type FollowedKey, ownsItsPulls } from "../domain/follow.ts";
import { validateLaunchFact } from "../domain/launch.ts";
import { terminalLaunch } from "../domain/managed-launch.ts";
import {
  currentStep,
  holdsArtifact,
  waitingForRolloutCheck,
} from "../domain/run.ts";
import type { OrchestratorStore } from "../ports.ts";
import type { FakeDatabase, FakeTx } from "./fake-database.ts";

const keyOf = (key: FollowedKey) =>
  `${key.artifact}\u0000${key.service}\u0000${key.number}`;

export function createFakeOrchestratorStore(
  db: FakeDatabase,
): OrchestratorStore<FakeTx> {
  return {
    transaction: db.transaction,
    async lockLaunch() {},
    async launchHistory(tx, launch) {
      return tx.state.launches.get(launch) ?? [];
    },
    async projectLaunch(tx, launch, event) {
      validateLaunchFact(launch, event);
      const events = tx.state.launches.get(launch) ?? [];
      if (
        [...tx.state.launches.values()].some((entries) =>
          entries.some((existing) => existing.id === event.id),
        )
      )
        throw new Error("duplicate launch fact");
      tx.state.launches.set(launch, [...events, event]);
    },
    async managedLaunch(tx, id) {
      return tx.state.managedLaunches.get(id) ?? null;
    },
    async managedLaunches(tx) {
      return [...tx.state.managedLaunches.values()]
        .filter(
          (run) =>
            !terminalLaunch(run) ||
            run.dueAt !== null ||
            run.alertDueAt !== null,
        )
        .toSorted((a, b) => a.order - b.order);
    },
    async saveManagedLaunch(tx, launch) {
      tx.state.managedLaunches.set(launch.view.launch, launch);
    },
    async loadRun(tx, id) {
      return tx.state.runs.get(id) ?? null;
    },
    async isArtifactArchived(tx, artifact) {
      return (
        !tx.state.knownArtifacts.has(artifact) ||
        tx.state.archivedArtifacts.has(artifact)
      );
    },
    async runOfWorkItem(tx, workItem) {
      return tx.state.workItems.get(workItem) ?? null;
    },
    async holdingRun(tx, artifact) {
      return (
        [...tx.state.runs.values()].find(
          (r) => r.artifact === artifact && holdsArtifact(r),
        )?.id ?? null
      );
    },
    async runsInMerge() {
      return [...db.committed().runs.values()]
        .filter(
          (r) =>
            (r.state === "going" || waitingForRolloutCheck(r)) &&
            currentStep(r)?.kind === "merge",
        )
        .toSorted((a, b) => a.startedAt.localeCompare(b.startedAt))
        .map((r) => r.id);
    },
    async followPullRequest(tx, pull) {
      tx.state.followed.set(keyOf(pull), { ...pull });
    },
    async unfollowPullRequest(tx, key, before) {
      const row = tx.state.followed.get(keyOf(key));
      if (row !== undefined && (before === undefined || row.since < before))
        tx.state.followed.delete(keyOf(key));
    },
    async followedPullRequest(tx, key) {
      return tx.state.followed.get(keyOf(key)) ?? null;
    },
    async pullRequestsToRead() {
      const state = db.committed();
      return [...state.followed.values()]
        .filter(
          (p) =>
            ![...state.runs.values()].some(
              (run) => run.artifact === p.artifact && ownsItsPulls(run),
            ),
        )
        .toSorted((a, b) => a.since - b.since);
    },
    async saveRun(tx, run) {
      const other = [...tx.state.runs.values()].find(
        (r) =>
          r.id !== run.id && r.artifact === run.artifact && holdsArtifact(r),
      );
      if (other !== undefined && holdsArtifact(run))
        throw new Error(
          `the artifact ${run.artifact} already has the run ${other.id} going or stopped`,
        );
      tx.state.runs.set(run.id, run);
      if (run.waiting !== null) tx.state.workItems.set(run.waiting, run.id);
    },
  };
}
