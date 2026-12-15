import { expect, test } from "bun:test";
import { instrumentRun, relayName, sessionName } from "./docker-args.ts";

test("isolates only a labelled Runner session and retains its other arguments", () => {
  const args = [
    "run",
    "--name",
    "quatilo-run-test-1",
    "--label",
    "quatilo.run=test-1",
    "--read-only",
    "--memory",
    "512m",
    "real-image",
    "serve",
  ];
  expect(
    instrumentRun(
      args,
      "real-image",
      "fixture-image",
      "test-net",
      "/logs/test",
      "scope",
    ),
  ).toEqual([
    "run",
    "--network",
    "test-net",
    "--label",
    "quatilo.synthetic.scope=scope",
    "--mount",
    "type=bind,src=/logs/test,dst=/run/synthetic/unexpected.log",
    "--name",
    "quatilo-run-test-1",
    "--label",
    "quatilo.run=test-1",
    "--read-only",
    "--memory",
    "512m",
    "fixture-image",
    "serve",
  ]);
});

test("leaves unrelated Docker runs alone and fails closed on unexpected session images", () => {
  const database = ["run", "--name", "database", "postgres"];
  expect(
    instrumentRun(database, "real-image", "fixture", "net", "/log", "scope"),
  ).toEqual(database);
  expect(() =>
    instrumentRun(
      ["run", "--label", "quatilo.run=test", "unknown-image"],
      "real-image",
      "fixture",
      "net",
      "/log",
      "scope",
    ),
  ).toThrow();
});

test("relays are stable and scoped by the session container", () => {
  const args = [
    "run",
    "--name",
    "quatilo-run-one",
    "--label",
    "quatilo.run=one",
  ];
  expect(sessionName(args)).toBe("quatilo-run-one");
  expect(relayName("scope-a", "quatilo-run-one")).toBe(
    relayName("scope-a", "quatilo-run-one"),
  );
  expect(relayName("scope-a", "quatilo-run-one")).not.toBe(
    relayName("scope-b", "quatilo-run-one"),
  );
  expect(() => sessionName(["run", "--label", "quatilo.run=one"])).toThrow();
});
