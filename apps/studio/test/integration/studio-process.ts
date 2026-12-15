// Starts Studio as a process, as `quatilo up` does, on a workspace written
// from the test fixtures, and plays a client of its API. It also plays the
// Runner on the real work queue, ending attempts as the Runner would, with no
// model call.
import { expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createPostgresContentStore } from "@quatilo/content-store";
import {
  isFactWriteRefused,
  postgresFactStore,
  writeFacts,
} from "@quatilo/fact-log";
import { claimWork, finishWork, postgresWorkStore } from "@quatilo/work-queue";
import { dump } from "js-yaml";
import type { Sql } from "postgres";
import {
  catalogYaml,
  ideaYaml,
  modelsYaml,
  opencodeJson,
  optionsYaml,
  reviewYaml,
  teamYaml,
} from "../../src/testing/fixtures.ts";
import { urlAs } from "./setup.ts";

const main = resolve(import.meta.dir, "../../src/main.ts");

export function fixtureWorkspace(): string {
  const folder = mkdtempSync(join(tmpdir(), "studio-ws-"));
  const write = (path: string, content: unknown) => {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(
      join(folder, path),
      path.endsWith(".json") ? JSON.stringify(content) : dump(content),
    );
  };
  write("catalog.yaml", catalogYaml);
  write("studio.yaml", optionsYaml);
  write("models.yaml", modelsYaml);
  write("opencode.json", opencodeJson);
  write("flows/idea.yaml", ideaYaml);
  write("flows/review.yaml", reviewYaml);
  write("teams/team.yaml", teamYaml);
  return folder;
}

/** Removes a folder; register it with afterAll at a test file's top level. */
export const removeFolder = (folder: string) =>
  rmSync(folder, { recursive: true, force: true });

async function freePort(): Promise<number> {
  const probe = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response(),
  });
  const port = probe.port as number;
  probe.stop(true);
  return port;
}

export async function waitFor<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  ms = 15_000,
): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > until)
      throw new Error(
        `timed out waiting; last value: ${JSON.stringify(value)}`,
      );
    await Bun.sleep(100);
  }
}

export type Answer = {
  status: number;
  body: Record<string, unknown> & { error?: { code: string } };
};

/** Studio running on a workspace, with its API as a client. */
export async function startStudio(workspace: string) {
  const port = await freePort();
  const env = { ...process.env, DATABASE_URL: urlAs("studio") };
  const child = Bun.spawn(
    ["bun", main, "serve", "--workspace", workspace, "--port", String(port)],
    {
      env,
      stdout: "ignore",
      stderr: "pipe",
    },
  );
  /** Stops Studio; register it with afterAll at a test file's top level. */
  const stop = async () => {
    child.kill("SIGTERM");
    return child.exited;
  };
  const base = `http://127.0.0.1:${port}`;
  await waitFor(
    () =>
      fetch(`${base}/catalog`).then(
        (r) => r.status,
        () => 0,
      ),
    (status) => status === 401,
  );
  const tokens = new Map<string, string>();
  const answers: string[] = [];

  async function call(
    method: string,
    path: string,
    person: string | null,
    body?: unknown,
  ): Promise<Answer> {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(person === null
          ? {}
          : { authorization: `Bearer ${tokens.get(person)}` }),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    answers.push(text);
    return {
      status: response.status,
      body: text === "" ? {} : JSON.parse(text),
    };
  }

  /** Runs Studio's `user-add` or `user-password` with the password piped. */
  async function account(
    command: "user-add" | "user-password",
    username: string,
    password: string,
  ) {
    const run = Bun.spawn(
      ["bun", main, command, username, "--workspace", workspace],
      {
        env,
        stdin: new TextEncoder().encode(`${password}\n`),
        stdout: "ignore",
        stderr: "pipe",
      },
    );
    return {
      code: await run.exited,
      stderr: await new Response(run.stderr).text(),
    };
  }

  const addUser = (username: string, password = "a-long-password") =>
    account("user-add", username, password);

  const changePassword = (username: string, password: string) =>
    account("user-password", username, password);

  async function signIn(username: string) {
    expect((await addUser(username)).code).toBe(0);
    const answer = await call("POST", "/sessions", null, {
      username,
      password: "a-long-password",
    });
    expect(answer.status).toBe(201);
    tokens.set(username, answer.body.token as string);
  }

  return {
    base,
    call,
    addUser,
    changePassword,
    signIn,
    tokens,
    child,
    answers,
    stop,
  };
}

/** Attempts as `run.attempt-ended` lists them: the queue's claimer is not part of the fact. */
const plainAttempts = (
  attempts:
    | readonly { attempt: number; ending: string; diagnostic: string | null }[]
    | null,
) =>
  attempts?.map(({ attempt, ending, diagnostic }) => ({
    attempt,
    ending,
    diagnostic,
  })) ?? null;

/** The Runner's part, on the real queue as the components' database user. */
export function runnerDouble(sql: Sql) {
  const work = postgresWorkStore(sql);
  const facts = postgresFactStore(sql);
  const content = createPostgresContentStore(sql);
  const attemptLimit = 3;

  const ended = (
    claimed: { id: string; attempt: number; flowRun: string },
    input: {
      ending: "result" | "lease-expired";
      result: Record<string, unknown> | null;
      item: string;
      attempts: unknown;
    },
  ) => ({
    id: crypto.randomUUID(),
    type: "run.attempt-ended",
    version: 1,
    time: new Date().toISOString(),
    producer: "runner",
    actor: { kind: "component", id: "runner" },
    flowRun: claimed.flowRun,
    causedBy: claimed.id,
    payload: { runId: claimed.id, attempt: claimed.attempt, ...input },
  });

  const record = async (
    tx: Parameters<Parameters<typeof work.transaction>[0]>[0],
    events: unknown[],
  ) => {
    const written = await writeFacts(facts, tx, events);
    if (isFactWriteRefused(written))
      throw new Error(JSON.stringify(written.refusal));
  };

  async function claim(leaseMs = 60_000) {
    return work.transaction(async (tx) => {
      const c = await claimWork(work, tx, {
        types: ["session.run"],
        leaseMs,
        attemptLimit,
        claimer: "test-runner",
      });
      await record(
        tx,
        c.expired.map((e) =>
          ended(
            {
              id: e.event.id as string,
              attempt: e.attempt,
              flowRun: e.event.flowRun as string,
            },
            {
              ending: "lease-expired",
              result: null,
              item: e.item,
              attempts: plainAttempts(e.attempts),
            },
          ),
        ),
      );
      return {
        commit: true,
        result:
          c.claimed === null
            ? null
            : {
                id: c.claimed.id,
                attempt: c.claimed.attempt,
                flowRun: c.claimed.event.flowRun as string,
                payload: c.claimed.event.payload as Record<string, unknown>,
              },
      };
    });
  }

  async function finish(
    claimed: { id: string; attempt: number; flowRun: string },
    outcome:
      | { files: Record<string, string> }
      | { diagnostic: "timeout" | "session-error" },
  ) {
    const files =
      "files" in outcome
        ? await Promise.all(
            Object.entries(outcome.files).map(async ([path, text]) => {
              const bytes = new TextEncoder().encode(text);
              const written = await content.write(bytes);
              if (written.kind !== "written") throw new Error(written.reason);
              return { path, hash: written.hash, size: bytes.byteLength };
            }),
          )
        : null;
    const succeeded = files !== null;
    const result = {
      runId: claimed.id,
      attempt: claimed.attempt,
      outcome: succeeded ? "succeeded" : "failed",
      diagnostic: succeeded
        ? null
        : (outcome as { diagnostic: string }).diagnostic,
      output: succeeded ? { files } : null,
      usage: null,
      evidence: null,
      durationMs: 10,
    };
    return work.transaction(async (tx) => {
      const done = await finishWork(work, tx, {
        id: claimed.id,
        attempt: claimed.attempt,
        outcome: succeeded ? "succeeded" : "failed",
        diagnostic: result.diagnostic,
        retry: true,
        attemptLimit,
      });
      if (done.kind !== "finished") throw new Error(`finish ${done.kind}`);
      await record(tx, [
        ended(claimed, {
          ending: "result",
          result,
          item: done.item,
          attempts: plainAttempts(done.attempts),
        }),
      ]);
      return { commit: true, result: done.item };
    });
  }

  return { claim, finish };
}
