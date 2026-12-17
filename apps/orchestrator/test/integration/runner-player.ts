// Plays the Runner's half of a code session on the real queue
// (specs/016-orchestrator/research.md R10), with no model and no network:
// it claims `session.run` items as the components' database user, prepares
// each service's local bare repository on the request's branch as spec 015
// says the Runner does, applies the edits a test scripts for the step,
// commits, pushes, opens or moves the pull request in the stand-in's state,
// stores `outcome.json` and ends the attempt with `run.attempt-ended`.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPostgresContentStore } from "@quatilo/content-store";
import {
  isFactWriteRefused,
  postgresFactStore,
  writeFacts,
} from "@quatilo/fact-log";
import { claimWork, finishWork, postgresWorkStore } from "@quatilo/work-queue";
import type { Sql } from "postgres";
import {
  type CodeHostControl,
  pullUrl,
} from "../../src/testing/code-host.fake.ts";

/** Git with no machine configuration, hooks or prompts. */
export function git(cwd: string, ...args: string[]): string {
  const run = Bun.spawnSync(["git", ...args], {
    cwd,
    env: {
      PATH: process.env.PATH ?? "",
      HOME: tmpdir(),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_TERMINAL_PROMPT: "0",
      GIT_AUTHOR_NAME: "runner-player",
      GIT_AUTHOR_EMAIL: "runner@example.com",
      GIT_COMMITTER_NAME: "runner-player",
      GIT_COMMITTER_EMAIL: "runner@example.com",
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (run.exitCode !== 0)
    throw new Error(`git ${args.join(" ")}: ${run.stderr.toString()}`);
  return run.stdout.toString().trim();
}

/** A bare repository whose `main` holds one file. */
export function bareRepository(
  root: string,
  name: string,
  file: string,
  text: string,
): string {
  const bare = join(root, `${name}.git`);
  git(root, "init", "--bare", "--initial-branch=main", bare);
  const work = mkdtempSync(join(tmpdir(), `${name}-seed-`));
  git(work, "clone", bare, ".");
  git(work, "checkout", "-b", "main");
  writeFileSync(join(work, file), text);
  git(work, "add", "-A");
  git(work, "commit", "-m", "start");
  git(work, "push", "origin", "main");
  rmSync(work, { recursive: true, force: true });
  return bare;
}

/** Commits files on the bare repository's `main`, as another change merged meanwhile. */
export function commitOnMain(
  bare: string,
  files: Record<string, string>,
): string {
  const work = mkdtempSync(join(tmpdir(), "main-"));
  try {
    git(work, "clone", bare, ".");
    for (const [path, text] of Object.entries(files))
      writeFileSync(join(work, path), text);
    git(work, "add", "-A");
    git(work, "commit", "-m", "meanwhile on main");
    git(work, "push", "origin", "main");
    return git(work, "rev-parse", "HEAD");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Merges the branch into `main` of the bare repository, as the code host does, and returns the merge commit. */
export function mergeOnHost(bare: string, branch: string): string {
  const work = mkdtempSync(join(tmpdir(), "merge-"));
  try {
    git(work, "clone", bare, ".");
    git(work, "merge", "--no-ff", "-m", `Merge ${branch}`, `origin/${branch}`);
    git(work, "push", "origin", "main");
    return git(work, "rev-parse", "HEAD");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export type Service = Readonly<{ id: string; url: string; bare: string }>;

/** A pull request the player opened or moved, as the Runner reports it with `run.pull-request-ready`. */
type ReadyPull = Readonly<{
  service: string;
  number: number;
  url: string;
  opened: boolean;
}>;

export type Claimed = Readonly<{
  id: string;
  attempt: number;
  flowRun: string;
  artifact: string;
  payload: Readonly<{
    session: { skill: string };
    input: { step: string; sentBack: unknown };
    code: { branch: string; prepare: "continue" | "update" | "from-scratch" };
  }>;
}>;

/** What a scripted session does: files it edits per service, and the outcome it writes. */
export type Play = Readonly<{
  edits?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  outcome: unknown;
}>;
type RoundPlay = Readonly<{ files: Readonly<Record<string, string>> }>;

export function runnerPlayer(
  sql: Sql,
  services: readonly Service[],
  control: CodeHostControl,
) {
  const work = postgresWorkStore(sql);
  const facts = postgresFactStore(sql);
  const content = createPostgresContentStore(sql);
  const attemptLimit = 3;
  const prepared: string[] = [];

  async function claim(): Promise<Claimed | null> {
    return work.transaction(async (tx) => {
      const c = await claimWork(work, tx, {
        types: ["session.run"],
        leaseMs: 60_000,
        attemptLimit,
        claimer: "runner-player",
      });
      return {
        commit: true,
        result:
          c.claimed === null
            ? null
            : {
                id: c.claimed.id,
                attempt: c.claimed.attempt,
                flowRun: c.claimed.event.flowRun as string,
                artifact: c.claimed.event.artifact as string,
                payload: c.claimed.event.payload as Claimed["payload"],
              },
      };
    });
  }

  /** Prepares, edits, commits and pushes each service, and opens or moves its pull request; returns them. */
  function code(claimed: Claimed, edits: Play["edits"]): ReadyPull[] {
    const ready: ReadyPull[] = [];
    const { branch, prepare } = claimed.payload.code;
    for (const s of services) {
      const dir = mkdtempSync(join(tmpdir(), `${s.id}-run-`));
      prepared.push(dir);
      git(dir, "clone", s.bare, ".");
      const exists = git(dir, "ls-remote", "--heads", "origin", branch) !== "";
      if (!exists || prepare === "from-scratch")
        git(dir, "checkout", "-b", branch, "origin/main");
      else git(dir, "checkout", "-b", branch, `origin/${branch}`);
      if (exists && prepare === "update") {
        const merged = Bun.spawnSync(
          ["git", "merge", "--no-edit", "-X", "ours", "origin/main"],
          {
            cwd: dir,
            env: {
              PATH: process.env.PATH ?? "",
              GIT_CONFIG_GLOBAL: "/dev/null",
              GIT_CONFIG_NOSYSTEM: "1",
              GIT_AUTHOR_NAME: "r",
              GIT_AUTHOR_EMAIL: "r@example.com",
              GIT_COMMITTER_NAME: "r",
              GIT_COMMITTER_EMAIL: "r@example.com",
            },
          },
        );
        if (merged.exitCode !== 0) throw new Error(merged.stderr.toString());
      }
      for (const [path, text] of Object.entries(edits?.[s.id] ?? {}))
        writeFileSync(join(dir, path), text);
      git(dir, "add", "-A");
      const changed = git(dir, "status", "--porcelain") !== "";
      if (changed)
        git(
          dir,
          "commit",
          "-m",
          `${claimed.payload.input.step}: ${claimed.id}`,
        );
      const head = git(dir, "rev-parse", "HEAD");
      const remote = exists ? git(dir, "rev-parse", `origin/${branch}`) : null;
      if (head === remote) continue;
      if (!exists && !changed) continue;
      git(dir, "push", "--force-with-lease", "origin", `${branch}:${branch}`);
      const open = control
        .pulls()
        .find(
          (p) =>
            p.repository === s.url && p.branch === branch && p.state === "open",
        );
      if (open === undefined) {
        const number = control.open(s.url, { branch, base: "main", head });
        ready.push({
          service: s.id,
          number,
          url: pullUrl(s.url, number),
          opened: true,
        });
      } else {
        control.patch(s.url, open.number, {
          head,
          mergeable: true,
          behind: false,
        });
        ready.push({
          service: s.id,
          number: open.number,
          url: pullUrl(s.url, open.number),
          opened: false,
        });
      }
    }
    return ready;
  }

  async function finish(
    claimed: Claimed,
    output: Readonly<Record<string, string>>,
    ready: readonly ReadyPull[] = [],
  ) {
    const files = await Promise.all(
      Object.entries(output).map(async ([path, text]) => {
        const bytes = new TextEncoder().encode(text);
        const written = await content.write(bytes);
        if (written.kind !== "written") throw new Error(written.reason);
        return { path, hash: written.hash, size: bytes.byteLength };
      }),
    );
    const result = {
      runId: claimed.id,
      attempt: claimed.attempt,
      outcome: "succeeded",
      diagnostic: null,
      output: { files },
      usage: null,
      evidence: null,
      durationMs: 10,
    };
    await work.transaction(async (tx) => {
      const done = await finishWork(work, tx, {
        id: claimed.id,
        attempt: claimed.attempt,
        outcome: "succeeded",
        diagnostic: null,
        retry: true,
        attemptLimit,
      });
      if (done.kind !== "finished") throw new Error(`finish ${done.kind}`);
      const recorded = await writeFacts(facts, tx, [
        ...ready.map((pull) => ({
          id: crypto.randomUUID(),
          type: "run.pull-request-ready",
          version: 1,
          time: new Date().toISOString(),
          producer: "runner",
          actor: { kind: "component", id: "runner/runner-player" },
          flowRun: claimed.flowRun,
          causedBy: claimed.id,
          payload: { runId: claimed.id, attempt: claimed.attempt, ...pull },
        })),
        {
          id: crypto.randomUUID(),
          type: "run.attempt-ended",
          version: 1,
          time: new Date().toISOString(),
          producer: "runner",
          actor: { kind: "component", id: "runner/runner-player" },
          artifact: claimed.artifact,
          flowRun: claimed.flowRun,
          causedBy: claimed.id,
          payload: {
            runId: claimed.id,
            attempt: claimed.attempt,
            ending: "result",
            result,
            item: done.item,
            attempts: null,
          },
        },
      ]);
      if (isFactWriteRefused(recorded))
        throw new Error(JSON.stringify(recorded.refusal));
      return { commit: true, result: null };
    });
  }

  /** Runs one claimed session as `play` scripts it; false when no item waits. */
  async function playOnce(
    play: (claimed: Claimed) => Play | RoundPlay,
    reportPullRequests = false,
  ): Promise<Claimed | null> {
    const claimed = await claim();
    if (claimed === null) return null;
    const scripted = play(claimed);
    if ("files" in scripted) await finish(claimed, scripted.files);
    else {
      const ready = code(claimed, scripted.edits);
      await finish(
        claimed,
        {
          "outcome.json":
            typeof scripted.outcome === "string"
              ? scripted.outcome
              : JSON.stringify(scripted.outcome),
        },
        reportPullRequests ? ready : [],
      );
    }
    return claimed;
  }

  const cleanUp = () => {
    for (const dir of prepared) rmSync(dir, { recursive: true, force: true });
  };

  return { playOnce, cleanUp };
}
