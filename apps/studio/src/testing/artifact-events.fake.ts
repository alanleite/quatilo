import type { ArtifactEvents } from "../ports.ts";
import type { FakeDatabase, FakeTx } from "./fake-database.ts";

export function createFakeArtifactEvents(
  db: FakeDatabase,
): ArtifactEvents<FakeTx> {
  return {
    async executionForWork(tx, artifact, workItem, before) {
      const ids = [
        ...new Set(
          tx.state.artifactEvents
            .filter(
              (event) =>
                event.artifact === artifact &&
                event.type === "execution-step.started" &&
                event.workItem === workItem &&
                typeof event.executionRun === "string" &&
                BigInt(String(event.position)) < BigInt(before),
            )
            .map((event) => event.executionRun as string),
        ),
      ];
      return ids.length === 1 ? (ids[0] ?? null) : null;
    },
    async save(tx, event) {
      if (
        !tx.state.artifactEvents.some(
          (stored) => stored.position === event.position,
        )
      ) {
        tx.state.artifactEvents.push(structuredClone(event));
        if (
          tx.state.artifacts.has(String(event.artifact)) &&
          ((typeof event.type === "string" &&
            event.type.startsWith("launch.")) ||
            event.type === "execution-rollout.wait-changed" ||
            event.type === "execution-run.stopped" ||
            event.type === "execution-run.resolution-requested" ||
            event.type === "execution-run.resolution-rejected" ||
            event.type === "execution-run.resolved")
        ) {
          const artifact = String(event.artifact);
          tx.state.revisions.set(
            artifact,
            (tx.state.revisions.get(artifact) ?? 0) + 1,
          );
          tx.state.updatedAt.set(artifact, new Date().toISOString());
          tx.state.collectionRevision += 1;
        }
      }
    },
    async after(artifact, position) {
      return db
        .committed()
        .artifactEvents.filter(
          (event) =>
            event.artifact === artifact &&
            BigInt(String(event.position)) > BigInt(position),
        )
        .toSorted((a, b) =>
          BigInt(String(a.position)) < BigInt(String(b.position)) ? -1 : 1,
        );
    },
  };
}
