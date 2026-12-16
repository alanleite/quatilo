// The in-memory StudioStore, on the shared fake database; it applies changes
// with the domain's `applyChanges`, as the adapter applies them in SQL.
import { writeFakeContentInTransaction } from "@quatilo/content-store/testing";
import { hasArchiveBlockers } from "../domain/archive.ts";
import { executionHold } from "../domain/reopen.ts";
import { launchesOf } from "../domain/launch.ts";
import { actionAvailable } from "../domain/list.ts";
import { executionRunsOf } from "../domain/restart.ts";
import { type Artifact, applyChanges } from "../domain/run.ts";
import type { StudioStore } from "../ports.ts";
import type { FakeDatabase, FakeTx } from "./fake-database.ts";

const none: Artifact = {
  id: "",
  createdBy: "",
  createdAt: "",
  title: null,
  titleEditedByPerson: false,
  tags: [],
  currentFlowRun: null,
  archivedAt: null,
  archivedBy: null,
  library: { files: [], revision: 0 },
  runs: [],
};

export function createFakeStudioStore(db: FakeDatabase): StudioStore<FakeTx> {
  const sessions = new Map<string, { username: string; expiresAt: string }>();
  return {
    transaction: db.transaction,
    async storeContent(tx, bytes) {
      return writeFakeContentInTransaction(tx.state.contents, bytes);
    },
    async libraryActions(tx, artifact) {
      return tx.state.libraryActions.filter(
        (action) => action.artifact === artifact,
      );
    },
    async addLibraryAction(tx, action) {
      tx.state.libraryActions.push(action);
    },
    async libraryOperation(tx, artifact, person, id) {
      return (
        tx.state.libraryOperations.find(
          (operation) =>
            operation.artifact === artifact &&
            operation.person === person &&
            operation.id === id,
        ) ?? null
      );
    },
    async addLibraryOperation(tx, operation) {
      tx.state.libraryOperations.push(operation);
    },
    async loadArtifact(tx, id) {
      return tx.state.artifacts.get(id) ?? null;
    },
    async hasOngoingWork(tx, artifact) {
      const facts = tx.state.facts.filter((fact) => fact.artifact === artifact);
      const work = tx.state.work
        .filter((item) => item.event.artifact === artifact)
        .map((item) => ({
          id: String(item.event.id),
          state: tx.state.finishedWork.has(String(item.event.id))
            ? "completed"
            : "waiting",
        }));
      const pending = (reader: string) =>
        tx.state.facts.filter(
          (_, index) => index + 1 > (tx.state.readerPositions.get(reader) ?? 0),
        );
      return hasArchiveBlockers(
        artifact,
        work,
        facts,
        pending("studio"),
        pending("studio-artifact-events"),
        pending("orchestrator"),
      );
    },
    async executionHold(tx, artifact) {
      return executionHold(
        tx.state.facts.filter((fact) => fact.artifact === artifact),
        tx.state.facts.filter(
          (fact, index) =>
            fact.artifact === artifact &&
            index + 1 > (tx.state.readerPositions.get("orchestrator") ?? 0),
        ),
      );
    },
    async listArtifacts(tx, archived) {
      return [...tx.state.artifacts.values()]
        .filter((a) => (a.archivedAt !== null) === archived)
        .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async listCandidates(tx, query) {
      const six = (time: string) =>
        time.replace(
          /(?:\.(\d{1,6}))?Z$/,
          (_, fraction: string | undefined) =>
            `.${(fraction ?? "").padEnd(6, "0")}Z`,
        );
      return [...tx.state.artifacts.values()]
        .map((artifact) => {
          const run = artifact.runs.at(-1);
          const decl =
            run?.state === "running"
              ? run.flow.steps[run.currentStep]
              : undefined;
          const step =
            run?.state === "running" ? run.steps[run.currentStep] : undefined;
          const events = tx.state.artifactEvents.filter(
            (event) => event.artifact === artifact.id,
          );
          const stopped = executionRunsOf(events).filter(
            (execution) => execution.state === "stopped",
          );
          const pendingLaunches = launchesOf(events).flatMap(
            ({ launch, execution, pending }) =>
              pending === null
                ? []
                : [{ launch, execution, reason: pending.reason }],
          );
          const stoppedExecutions = stopped.map((execution) => ({
            executionRun: execution.id,
            kind: execution.kind ?? "",
            reason: execution.reason ?? "",
          }));
          const summary = {
            id: artifact.id,
            title: artifact.title,
            tags: [...artifact.tags],
            createdBy: artifact.createdBy,
            createdAt: six(artifact.createdAt),
            updatedAt: six(
              tx.state.updatedAt.get(artifact.id) ?? artifact.createdAt,
            ),
            archived: artifact.archivedAt !== null,
            archivedAt: artifact.archivedAt,
            archivedBy: artifact.archivedBy,
            ...(stoppedExecutions.length > 0 ? { stoppedExecutions } : {}),
            ...(pendingLaunches.length > 0 ? { pendingLaunches } : {}),
            flowRun:
              run === undefined
                ? null
                : {
                    id: run.id,
                    flow: {
                      id: run.flow.id,
                      name: run.flow.name,
                      version: run.flow.version,
                    },
                    state: run.state,
                    step:
                      step === undefined || decl === undefined
                        ? null
                        : {
                            id: decl.id,
                            name: decl.name,
                            state: step.state,
                            version: step.currentVersion,
                          },
                  },
            finishedFlowRuns: artifact.runs
              .filter((r) => r.state === "finished" && r.finishedAt !== null)
              .toSorted(
                (a, b) =>
                  (a.finishedAt ?? "").localeCompare(b.finishedAt ?? "") ||
                  a.ordinal - b.ordinal,
              )
              .map((r) => ({
                id: r.id,
                flow: {
                  id: r.flow.id,
                  name: r.flow.name,
                  version: r.flow.version,
                },
                finishedAt: r.finishedAt as string,
              })),
          };
          return {
            summary,
            position: { createdAt: summary.createdAt, id: artifact.id },
            requiredRoles: decl?.rule.roles ?? [],
            stoppedExecutions: stopped.map(
              (execution) => execution.execution.id,
            ),
            reacted:
              run?.reactions.some(
                (r) =>
                  r.stepIndex === run.currentStep &&
                  r.number === step?.currentVersion &&
                  r.selectionRevision === artifact.library.revision &&
                  r.person === query.person,
              ) ?? false,
            actionAvailable:
              decl !== undefined &&
              run !== undefined &&
              actionAvailable(
                (
                  run.versions.find(
                    (version) =>
                      version.stepIndex === run.currentStep &&
                      version.number === step?.currentVersion,
                  )?.fields ?? []
                ).map((field) => ({
                  readOnly: field.readOnly,
                  required: field.required,
                  input: run.inputs.find(
                    (input) =>
                      input.stepIndex === run.currentStep &&
                      input.number === step?.currentVersion &&
                      input.field === field.name &&
                      input.person === query.person,
                  )?.value,
                })),
                decl.skills,
              ),
          };
        })
        .filter(
          ({ summary, position }) =>
            (query.filters.archive === "all" ||
              summary.archived === (query.filters.archive === "archived")) &&
            (query.filters.flow === null ||
              summary.flowRun?.flow.id === query.filters.flow) &&
            (query.filters.step === null ||
              summary.flowRun?.step?.id === query.filters.step) &&
            (query.filters.tag == null ||
              summary.tags.includes(query.filters.tag)) &&
            (query.filters.finishedFlow == null ||
              summary.finishedFlowRuns.some(
                (r) => r.flow.id === query.filters.finishedFlow,
              )) &&
            (!query.filters.executionStopped ||
              summary.stoppedExecutions !== undefined) &&
            (query.filters.updatedSince === null ||
              summary.updatedAt >= six(query.filters.updatedSince)) &&
            (query.position === null ||
              position.createdAt < query.position.createdAt ||
              (position.createdAt === query.position.createdAt &&
                position.id > query.position.id)),
        )
        .toSorted(
          (a, b) =>
            b.position.createdAt.localeCompare(a.position.createdAt) ||
            a.position.id.localeCompare(b.position.id),
        )
        .slice(0, query.limit);
    },
    async artifactOfFlowRun(tx, flowRun) {
      for (const a of tx.state.artifacts.values())
        if (a.runs.some((r) => r.id === flowRun)) return a.id;
      return null;
    },
    async artifactOfWorkItem(tx, workItem) {
      for (const a of tx.state.artifacts.values())
        for (const run of a.runs)
          for (const round of run.rounds)
            if (round.items.some((i) => i.workItem === workItem)) return a.id;
      return null;
    },
    async apply(tx, artifact, changes) {
      for (const change of changes)
        if (change.kind === "add-library-action")
          tx.state.libraryActions.push(change.action);
      const next = applyChanges(
        tx.state.artifacts.get(artifact) ?? none,
        changes,
      );
      if (next.id !== artifact)
        throw new Error(`changes for ${artifact} made ${next.id}`);
      tx.state.artifacts.set(artifact, next);
      tx.state.revisions.set(
        artifact,
        (tx.state.revisions.get(artifact) ?? 0) + 1,
      );
      tx.state.updatedAt.set(artifact, new Date().toISOString());
      tx.state.collectionRevision += 1;
    },
    async revision(artifact) {
      return db.committed().revisions.get(artifact) ?? null;
    },
    async collectionRevision() {
      return db.committed().collectionRevision;
    },
    async createSession(token, username, expiresAt) {
      sessions.set(token, { username, expiresAt });
    },
    async personOfToken(token, now) {
      const session = sessions.get(token);
      return session !== undefined &&
        Date.parse(session.expiresAt) > Date.parse(now)
        ? session.username
        : null;
    },
    async endSession(token, now) {
      const session = sessions.get(token);
      if (session && Date.parse(session.expiresAt) > Date.parse(now))
        session.expiresAt = now;
    },
    async endSessions(username, now) {
      for (const session of sessions.values())
        if (
          session.username === username &&
          Date.parse(session.expiresAt) > Date.parse(now)
        )
          session.expiresAt = now;
    },
  };
}
