import { expect, test } from "bun:test";
import { join } from "node:path";
import { classify, isTest, selection, violations } from "./test-suites.ts";

test("every test belongs to exactly one suite", () => {
  const files = ["apps/a/test/x.test.ts", "apps/a/test/integration/y.test.ts"];
  expect(classify(files)).toEqual({
    synthetic: [files[0]],
    integration: [files[1]],
  });
});

test("test and spec filenames are classified", () => {
  expect(isTest("a/example.spec.ts")).toBe(true);
  expect(isTest("a/example_test.ts")).toBe(true);
  expect(isTest("a/example_test_extra.ts")).toBe(true);
  expect(isTest("a/container-spec.ts")).toBe(false);
  expect(isTest("a/helper.ts")).toBe(false);
});

test("synthetic tests reject direct infrastructure imports and network calls", () => {
  for (const source of [
    'import postgres from "postgres";',
    'import { connect } from "node:net";',
    'import { adapter } from "../src/adapters/docker.ts";',
    'fetch("http://127.0.0.1/");',
    "Bun.serve({ fetch() {} });",
    'new WebSocket("ws://localhost");',
    'Bun.spawn(["docker", "ps"]);',
    'Bun.spawn({ cmd: ["docker", "ps"] });',
    'execSync("docker ps");',
    "$`docker ps`;",
    "const result = `$" + "{await fetch(url)}`;",
    'import { connect } from "node:http2";',
    'import { resolve } from "node:dns";',
  ]) {
    expect(violations({ "test/a.test.ts": source })).not.toEqual([]);
  }
});

test("integration selection keeps the suite when flags have values", () => {
  expect(selection(["--timeout", "30000"], ["a.test.ts"])).toEqual([
    "a.test.ts",
  ]);
  expect(selection(["/tmp/fixture.test.ts"], ["a.test.ts"])).toEqual([]);
});

test("the guard follows test helpers and ignores strings and integration files", () => {
  const tree = {
    "test/a.test.ts": 'import { f } from "./helper.ts"; f();',
    "test/helper.ts": 'export const f = () => fetch("http://localhost");',
    "test/integration/a.test.ts": 'fetch("http://localhost");',
  };
  expect(violations(tree)).toEqual(["test/helper.ts: network call"]);
  expect(violations({ "test/a.test.ts": 'const text = "fetch()";' })).toEqual(
    [],
  );
});

test("integration fails rather than skips when Docker is unavailable", () => {
  const result = Bun.spawnSync(
    [process.execPath, join(import.meta.dir, "synthetic-session/run.ts")],
    {
      env: { ...process.env, QUATILO_REAL_DOCKER: "" },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr.toString()).toContain("Docker and Bun are required");
});
