import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { postgresImage as cliImage } from "../../apps/cli/src/domain/state.ts";
import {
  readinessWaitMs,
  sessionContractTimeout,
} from "../../apps/runner/src/testing/agent-session.contract.ts";
import {
  databaseUrlFor,
  ownerOf,
  parseArgs,
  postgresImage,
  removedOrMissing,
  staleContainers,
  suiteRun,
} from "../test-database.ts";
import { workerDatabaseUrl } from "../test-worker-database.ts";

const root = join(import.meta.dir, "../..");

test("the session contract allows readiness and setup time in addition to completion", () => {
  expect(sessionContractTimeout(5_000)).toBe(5_000 + readinessWaitMs + 30_000);
});

test("cleanup accepts an absent container but reports other Docker errors", () => {
  expect(removedOrMissing({ ok: true, err: "" })).toBe(true);
  expect(
    removedOrMissing({ ok: false, err: "Error: No such container: test" }),
  ).toBe(true);
  expect(removedOrMissing({ ok: false, err: "Docker unavailable" })).toBe(
    false,
  );
});

test("a container created by docker run is removed when its start fails", () => {
  const dir = mkdtempSync(join(tmpdir(), "quatilo-test-docker-"));
  try {
    const fake = join(dir, "docker");
    const log = join(dir, "log");
    writeFileSync(
      fake,
      `#!/bin/sh
case "$1" in
  ps|info) exit 0 ;;
  run)
    while [ "$#" -gt 0 ]; do
      if [ "$1" = "--name" ]; then shift; name="$1"; break; fi
      shift
    done
    printf '%s\\n' "created $name" >> "$FAKE_LOG"
    touch "$FAKE_DIR/$name"
    echo "simulated start failure" >&2
    exit 1 ;;
  rm)
    for name do :; done
    [ -f "$FAKE_DIR/$name" ] || exit 1
    printf '%s\\n' "removed $name" >> "$FAKE_LOG"
    rm "$FAKE_DIR/$name"
    exit 0 ;;
  *) exit 2 ;;
esac
`,
      { mode: 0o700 },
    );
    const result = spawnSync(
      process.execPath,
      [join(root, "scripts/test-database.ts"), "bun", "-e", "process.exit(42)"],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          TEST_DATABASE_URL: "",
          PATH: `${dir}:${process.env.PATH}`,
          FAKE_DIR: dir,
          FAKE_LOG: log,
        },
      },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("simulated start failure");
    const [created, removed] = readFileSync(log, "utf8").trim().split("\n");
    const name = created?.replace(/^created /, "");
    expect(name).toMatch(/^quatilo-test-db-[a-f0-9]{8}$/);
    expect(removed).toBe(`removed ${name}`);
    expect(readdirSync(dir).sort()).toEqual(["docker", "log"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the test database uses the image of docker-compose.yml, the same as quatilo up", () => {
  expect(postgresImage()).toBe(cliImage);
});

test("a stale container is one of this machine whose run no longer runs", () => {
  const lines = [
    `a ${ownerOf("mac", 10)}`,
    `b ${ownerOf("mac", 11)}`,
    `c ${ownerOf("other", 12)}`,
    "d mac.local/13",
    "e mac/not-a-pid",
    "f",
    "",
  ];
  expect(staleContainers(lines, "mac", (pid) => pid === 11)).toEqual([
    "a",
    "d",
  ]);
  expect(staleContainers(lines, "mac.local", (pid) => pid !== 13)).toEqual([
    "d",
  ]);
  expect(ownerOf("mac.local", 1)).toBe("mac/1");
});

test("the URL names the random password and port on the loopback", () => {
  const url = new URL(databaseUrlFor("abc", "40001"));
  expect([url.username, url.password, url.host, url.pathname]).toEqual([
    "quatilo",
    "abc",
    "127.0.0.1:40001",
    "/quatilo",
  ]);
});

test("integration runs the suite on a database of its own; synthetic needs none", () => {
  const scripts = (
    JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    }
  ).scripts;
  expect(scripts["test:integration"]).toBe(
    "bun scripts/synthetic-session/run.ts",
  );
  expect(scripts["test:fast"]).not.toContain("test-database");
});

test("--databases names how many databases to start, one by default", () => {
  expect(parseArgs(["bun", "test"])).toEqual({
    databases: 1,
    command: ["bun", "test"],
  });
  expect(parseArgs(["--databases", "3", "bun", "test"])).toEqual({
    databases: 3,
    command: ["bun", "test"],
  });
  expect(parseArgs(["--databases", "0", "bun"])).toBeNull();
  expect(parseArgs(["--databases", "x", "bun"])).toBeNull();
});

test("several databases run bun test with one worker per database; one runs it as given", () => {
  const one = suiteRun(["bun", "test"], ["u1"]);
  expect(one).toEqual({
    command: ["bun", "test"],
    env: { DATABASE_URL: "u1" },
  });
  const three = suiteRun(["bun", "test"], ["u1", "u2", "u3"]);
  expect(three.command).toEqual(["bun", "test", "--parallel=3"]);
  expect(three.env).toEqual({
    DATABASE_URL: "u1",
    QUATILO_TEST_DATABASE_URLS: "u1 u2 u3",
  });
});

test("each worker takes the database of its number and never another's", () => {
  const env = { QUATILO_TEST_DATABASE_URLS: "u1 u2", DATABASE_URL: "u1" };
  expect(workerDatabaseUrl({ ...env, BUN_TEST_WORKER_ID: "1" })).toBe("u1");
  expect(workerDatabaseUrl({ ...env, BUN_TEST_WORKER_ID: "2" })).toBe("u2");
  expect(() => workerDatabaseUrl({ ...env, BUN_TEST_WORKER_ID: "3" })).toThrow(
    "Test worker 3 has no database",
  );
  // A test that set its own DATABASE_URL, and a run without workers, keep theirs.
  expect(
    workerDatabaseUrl({
      ...env,
      DATABASE_URL: "mine",
      BUN_TEST_WORKER_ID: "2",
    }),
  ).toBe("mine");
  expect(workerDatabaseUrl({ ...env })).toBe("u1");
  expect(
    workerDatabaseUrl({ DATABASE_URL: "u", BUN_TEST_WORKER_ID: "2" }),
  ).toBe("u");
});
