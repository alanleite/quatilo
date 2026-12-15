import { describe, expect, test } from "bun:test";
import {
  exitCode,
  isArgumentsRefused,
  parseArguments,
  parseServeArguments,
} from "../../src/domain/command.ts";

const full = [
  "run-step",
  "--config",
  "c.json",
  "--step",
  "s.json",
  "--workspace",
  "/ws",
  "--store",
  "/store",
  "--out",
  "r.json",
];

const problems = (argv: readonly string[]) => {
  const parsed = parseArguments(argv);
  return isArgumentsRefused(parsed) ? parsed.problems : [];
};

describe("parseArguments", () => {
  test("every argument, without --keep", () => {
    expect(parseArguments(full)).toEqual({
      config: "c.json",
      step: "s.json",
      workspace: "/ws",
      store: "/store",
      out: "r.json",
      keep: false,
    });
  });

  test("--keep anywhere", () => {
    expect(
      parseArguments([...full.slice(0, 3), "--keep", ...full.slice(3)]),
    ).toMatchObject({
      keep: true,
    });
  });

  test("a missing or unknown command", () => {
    expect(problems([])).toEqual(["missing command run-step"]);
    expect(problems(["run", ...full.slice(1)])).toEqual([
      "unknown command run",
    ]);
  });

  test("an unknown argument", () => {
    expect(problems([...full, "--verbose"])).toEqual([
      "unknown argument --verbose",
    ]);
    expect(problems([...full, "extra"])).toEqual(["unknown argument extra"]);
  });

  test("a missing value", () => {
    expect(problems([...full.slice(0, -1)])).toEqual(["--out needs a value"]);
    expect(problems(["run-step", "--config", "--step", "s.json"])).toContain(
      "--config needs a value",
    );
  });

  test("a missing argument", () => {
    expect(problems(full.slice(0, -2))).toEqual(["--out is missing"]);
  });

  test("a repeated argument", () => {
    expect(problems([...full, "--step", "other.json"])).toEqual([
      "--step is repeated",
    ]);
    expect(problems([...full, "--keep", "--keep"])).toEqual([
      "--keep is repeated",
    ]);
  });
});

describe("exitCode", () => {
  test("0 to 3 as the page says", () => {
    expect(
      exitCode({
        kind: "written",
        decision: { outcome: "succeeded", diagnostic: null },
      }),
    ).toBe(0);
    for (const decision of [
      { outcome: "failed", diagnostic: "timeout" },
      { outcome: "interrupted", diagnostic: "cancelled" },
      { outcome: "lost", diagnostic: "session-unreachable" },
    ] as const)
      expect(exitCode({ kind: "written", decision })).toBe(1);
    expect(exitCode({ kind: "refused", problems: ["x"] })).toBe(2);
    expect(exitCode({ kind: "not-written", reason: "disk full" })).toBe(3);
  });
});

describe("parseServeArguments (spec 005)", () => {
  test("the configuration and the workspace", () => {
    expect(
      parseServeArguments([
        "serve",
        "--workspace",
        "/ws",
        "--config",
        "c.json",
      ]),
    ).toEqual({ config: "c.json", workspace: "/ws" });
  });

  test("serve can opt into a local control socket", () => {
    expect(
      parseServeArguments([
        "serve",
        "--workspace",
        "/ws",
        "--config",
        "c.json",
        "--control",
        "/private/control",
      ]),
    ).toEqual({
      config: "c.json",
      workspace: "/ws",
      control: "/private/control",
    });
  });

  test("run-step rejects a serve control socket", () => {
    expect(
      isArgumentsRefused(
        parseArguments([
          "run-step",
          "--config",
          "c.json",
          "--workspace",
          "/ws",
          "--step",
          "s.json",
          "--store",
          "/store",
          "--out",
          "result.json",
          "--control",
          "/private/control",
        ]),
      ),
    ).toBe(true);
  });

  test("a missing, unknown or repeated argument is refused", () => {
    for (const argv of [
      ["serve", "--config", "c.json"],
      ["serve", "--config", "c.json", "--workspace", "/ws", "--keep"],
      ["serve", "--config", "c.json", "--workspace", "/ws", "--out", "r.json"],
      [
        "serve",
        "--config",
        "c.json",
        "--config",
        "d.json",
        "--workspace",
        "/ws",
      ],
      ["serve", "--config", "c.json", "--workspace", "/ws", "--bogus", "x"],
    ])
      expect(isArgumentsRefused(parseServeArguments(argv))).toBe(true);
  });
});
