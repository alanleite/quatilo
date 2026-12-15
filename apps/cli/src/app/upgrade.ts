import {
  advanceJournal,
  parseJournal,
  recoveryAction,
  type UpgradeJournal,
  type UpgradePhase,
} from "../domain/release";
import type { ReleaseRequest } from "../domain/stage";
import { releaseDirection, releaseLabel } from "../domain/version";
import type {
  Files,
  Installation,
  ReleaseSource,
  ReleaseStager,
} from "../ports";

type Result =
  | Readonly<{ kind: "upgraded"; commit: string }>
  | Readonly<{ kind: "already-current" }>
  | Readonly<{ kind: "no-newer"; newest: string }>
  | Readonly<{
      kind: "refused" | "blocked" | "restored" | "recovery-failed";
      reason: string;
    }>;

const attempt = async (operation: () => Promise<boolean>): Promise<boolean> =>
  operation().catch(() => false);

export async function upgrade(
  ports: Readonly<{
    files: Files;
    source: ReleaseSource;
    stager: ReleaseStager;
    installation: Installation;
  }>,
  input: Readonly<{
    data: string;
    release: ReleaseRequest;
    force: boolean;
    fenceToken: string;
    /** The operator named this release (`--version` or `--from`): an older one is refused instead of skipped. */
    explicit?: boolean;
  }>,
): Promise<Result> {
  const lock = await ports.files
    .lockUpgrade(input.data)
    .catch(() => ({ kind: "unavailable" }) as const);
  if (lock.kind !== "locked")
    return { kind: "blocked", reason: `installation lock is ${lock.kind}` };
  try {
    const previousJournal = await ports.files.readJournal(input.data);
    if (previousJournal.kind === "invalid")
      return { kind: "blocked", reason: "upgrade journal is invalid" };
    if (previousJournal.kind === "journal") {
      const existing = previousJournal.value;
      const recovery = recoveryAction(existing);
      if (recovery === "operator-recovery")
        return {
          kind: "blocked",
          reason:
            "database preparation was interrupted; operator recovery required before starting services",
        };
      if (recovery !== "restore") {
        const current = await ports.installation.current();
        const expected =
          recovery === "verify-candidate"
            ? existing.candidate
            : existing.previous;
        if (
          current?.path !== expected.path ||
          current.schema !== expected.schema ||
          !(await ports.installation.healthy()) ||
          !(await ports.files.clearJournal(input.data, existing))
        )
          return {
            kind: "blocked",
            reason: "completed upgrade state cannot be verified",
          };
      } else {
        if (existing.fenceToken === null)
          return { kind: "blocked", reason: "recovery fence is missing" };
        let restoring =
          existing.phase === "restoring"
            ? existing
            : advanceJournal(existing, "restoring");
        if (!restoring)
          return { kind: "blocked", reason: "journal cannot enter recovery" };
        if (restoring !== existing)
          await ports.files.writeJournal(input.data, restoring);
        if (input.force && !restoring.forceRollback) {
          restoring = { ...restoring, forceRollback: true };
          await ports.files.writeJournal(input.data, restoring);
        }
        const stopped = await ports.installation
          .stopRunner({
            force: input.force,
            rollback: true,
            fenceToken: existing.fenceToken,
          })
          .catch(() => "failed" as const);
        if (stopped === "timeout")
          return {
            kind: "blocked",
            reason: `rollback Runner ${stopped}: interrupted upgrade`,
          };
        const servicesStopped =
          stopped === "stopped" &&
          (await attempt(() => ports.installation.stopServices()));
        if (
          servicesStopped &&
          !(await attempt(() =>
            ports.installation.databaseMatches(existing.previous.path),
          ))
        )
          return {
            kind: "blocked",
            reason:
              "database compatibility with the previous version cannot be confirmed; operator recovery required",
          };
        if (
          !servicesStopped ||
          !(await attempt(() =>
            ports.installation.select(existing.previous.path),
          )) ||
          !(await attempt(() => ports.installation.start())) ||
          !(await attempt(() => ports.installation.healthy()))
        ) {
          const failed = advanceJournal(restoring, "recovery-failed");
          if (failed) await ports.files.writeJournal(input.data, failed);
          return { kind: "recovery-failed", reason: "interrupted upgrade" };
        }
        const restored = advanceJournal(restoring, "restored");
        if (!restored) throw new Error("invalid recovery transition");
        await ports.files.writeJournal(input.data, restored);
        return { kind: "restored", reason: "interrupted upgrade recovered" };
      }
    }
    const current = await ports.installation.current();
    if (!current)
      return { kind: "refused", reason: "installed version is unavailable" };
    const release = await ports.source.latest(input.release);
    if (release.kind !== "release")
      return { kind: "refused", reason: release.reason };
    if (
      release.input.root !== input.release.root ||
      release.input.repository !== input.release.repository ||
      release.input.platform !== input.release.platform
    )
      return { kind: "refused", reason: "release source identity differs" };
    if (release.identity.commit !== release.input.commit)
      return { kind: "refused", reason: "release commit differs" };
    const direction =
      current.commit === null
        ? "newer"
        : releaseDirection(
            {
              version: current.version,
              commit: current.commit,
              timestamp: current.timestamp,
            },
            release.identity,
          );
    if (direction === "older")
      return input.explicit
        ? {
            kind: "refused",
            reason: `${releaseLabel(release.identity)} is not newer than the installed ${releaseLabel({ version: current.version, commit: current.commit ?? "" })}; downgrades are refused`,
          }
        : { kind: "no-newer", newest: releaseLabel(release.identity) };
    const candidate = await ports.stager.stage(release.input);
    if (candidate.kind !== "staged")
      return { kind: "refused", reason: candidate.reason };
    if (candidate.commit !== release.input.commit)
      return { kind: "refused", reason: "release commit differs" };
    if (candidate.commit === current.commit)
      return candidate.schema === current.schema
        ? { kind: "already-current" }
        : {
            kind: "refused",
            reason: "schema fingerprint differs for the installed commit",
          };
    const problems = await ports.installation.validate(candidate.folder);
    if (problems.length)
      return { kind: "refused", reason: problems.join("\n") };
    let journal = parseJournal({
      version: 1,
      previous: {
        path: current.path,
        schema: current.schema,
        commit: current.commit,
      },
      candidate: {
        path: candidate.folder,
        schema: candidate.schema,
        commit: candidate.commit,
      },
      forceUpgrade: input.force,
      forceRollback: false,
      fenceToken: input.fenceToken,
      phase: "prepared",
    });
    if (!journal)
      return { kind: "refused", reason: "upgrade identity is invalid" };
    await ports.files.writeJournal(input.data, journal);
    const record = async (phase: UpgradePhase) => {
      const next = advanceJournal(journal as UpgradeJournal, phase);
      if (!next) throw new Error("invalid journal transition");
      await ports.files.writeJournal(input.data, next);
      journal = next;
    };
    const runner = (rollback: boolean) =>
      ports.installation
        .stopRunner({
          force: input.force,
          rollback,
          fenceToken: input.fenceToken,
        })
        .catch(() => "failed" as const);
    const recover = async (reason: string): Promise<Result> => {
      await record("restoring");
      if (input.force && journal) {
        journal = { ...journal, forceRollback: true };
        await ports.files.writeJournal(input.data, journal);
      }
      const stopped = await runner(true);
      if (stopped === "timeout")
        return {
          kind: "blocked",
          reason: `rollback Runner ${stopped}: ${reason}`,
        };
      const servicesStopped =
        stopped === "stopped" &&
        (await attempt(() => ports.installation.stopServices()));
      if (
        servicesStopped &&
        !(await attempt(() => ports.installation.databaseMatches(current.path)))
      )
        return {
          kind: "blocked",
          reason: `${reason}; database compatibility with the previous version cannot be confirmed; operator recovery required`,
        };
      if (
        !servicesStopped ||
        !(await attempt(() => ports.installation.select(current.path))) ||
        !(await attempt(() => ports.installation.start())) ||
        !(await attempt(() => ports.installation.healthy()))
      ) {
        await record("recovery-failed");
        return { kind: "recovery-failed", reason };
      }
      await record("restored");
      return { kind: "restored", reason };
    };
    const stopped = await runner(false);
    if (stopped === "unsupported" && journal) {
      if (!(await ports.files.clearJournal(input.data, journal)))
        return {
          kind: "blocked",
          reason: "unsupported Runner journal remains",
        };
    }
    if (stopped !== "stopped")
      return { kind: "blocked", reason: `upgrade Runner ${stopped}` };
    await record("drained");
    if (!(await attempt(() => ports.installation.stopServices())))
      return await recover("services did not stop");
    await record("migrating");
    const migration = await ports.installation
      .migrate(candidate.folder)
      .catch(() => "migration-failed" as const);
    if (migration !== "ready")
      return await recover(
        migration === "backup-failed"
          ? "database backup failed"
          : "database migration failed",
      );
    await record("switched");
    if (!(await attempt(() => ports.installation.select(candidate.folder))))
      return await recover("candidate switch failed");
    if (!(await attempt(() => ports.installation.start())))
      return await recover("candidate start failed");
    if (!(await attempt(() => ports.installation.healthy())))
      return await recover("candidate health failed");
    await record("healthy");
    return { kind: "upgraded", commit: candidate.commit };
  } catch {
    return {
      kind: "blocked",
      reason: "upgrade could not safely complete; recovery may be required",
    };
  } finally {
    await lock.release();
  }
}
