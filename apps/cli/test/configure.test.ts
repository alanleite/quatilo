import { expect, test } from "bun:test";
import { configureRunner } from "../src/app/configure";
import { isArgumentsRefused, parseCommand } from "../src/domain/command";
import {
  configuredRunner,
  inactiveCodeToken,
  type RunnerSettings,
} from "../src/domain/state";
import { createFakeFiles } from "../src/testing/files.fake";

test("configure accepts installation selection and a private preview address", () => {
  expect(parseCommand(["configure", "--data", "/data"])).toEqual({
    command: "configure",
    data: "/data",
  });
  expect(parseCommand(["configure"])).toEqual({
    command: "configure",
    data: null,
  });
  expect(
    parseCommand([
      "configure",
      "--data",
      "/data",
      "--preview-host",
      "10.0.0.5",
    ]),
  ).toEqual({
    command: "configure",
    data: "/data",
    previewHost: "10.0.0.5",
  });
  for (const args of [
    ["--data", ""],
    ["--data"],
    ["--workspace", "/ws"],
    ["--preview-host"],
    ["--preview-host", "8.8.8.8"],
  ])
    expect(isArgumentsRefused(parseCommand(["configure", ...args]))).toBe(true);
});

function setup(
  options: Readonly<{ problems?: string[]; restart?: boolean }> = {},
) {
  const fake = createFakeFiles();
  const reports: string[] = [];
  const saved: RunnerSettings[] = [];
  const operations: string[] = [];
  return {
    fake,
    reports,
    saved,
    operations,
    run: (previewHost?: string) =>
      configureRunner(
        {
          files: fake.files,
          async save(settings) {
            saved.push(settings);
            operations.push("save");
            return options.problems ?? [];
          },
          async restart() {
            operations.push("restart");
            return options.restart ?? true;
          },
          async clean() {
            operations.push("clean");
          },
          report: (message) => reports.push(message),
        },
        "/ws",
        previewHost,
      ),
  };
}

test("the new code configuration retains unrelated settings and an existing cache", () => {
  const settings = {
    auth: { kind: "token", token: "synthetic-token" },
    apiUrl: undefined,
  } as const;
  const current = {
    name: "runner",
    code: { cacheFolder: "/other/cache", app: {} },
  };
  expect(configuredRunner(current, settings, "/data", "code-token")).toEqual({
    config: {
      name: "runner",
      code: { tokenFile: "/data/code-token", cacheFolder: "/other/cache" },
    },
    cacheFolder: "/other/cache",
    makeCache: false,
  });
  expect(configuredRunner([], settings, "/data", "code-token")).toBeNull();
  expect(configuredRunner({}, settings, "/data", "code-token")?.makeCache).toBe(
    true,
  );
});

test("a preview-only configure preserves code settings and needs no credentials", async () => {
  const h = setup();
  const previewHost = "10.42.0.216";
  const current = {
    name: "runner",
    code: { tokenFile: "/data/code-token", cacheFolder: "/cache" },
  };
  expect(
    configuredRunner(current, { previewHost }, "/data", "ignored"),
  ).toEqual({
    config: { ...current, previewHost },
    makeCache: false,
  });
  expect(await h.run(previewHost)).toBe(0);
  expect(h.saved).toEqual([{ previewHost }]);
  expect(h.operations).toEqual(["save", "restart"]);
});

test("only superseded token files created by the CLI can be cleaned", () => {
  const active = `code-token-${"a".repeat(32)}`;
  expect(inactiveCodeToken(active, active)).toBe(false);
  expect(inactiveCodeToken("code-token", active)).toBe(true);
  expect(inactiveCodeToken(`code-token-${"b".repeat(32)}`, active)).toBe(true);
  expect(inactiveCodeToken("code-token-backup", active)).toBe(false);
});

test("requires credentials and refuses invalid settings before saving or restarting", async () => {
  const h = setup();
  expect(await h.run()).toBe(2);
  h.fake.written.set("/ws/.env", "QUATILO_GITHUB_APP_ID=123");
  expect(await h.run()).toBe(2);
  h.fake.written.set("/ws/.env", "QUATILO_GITHUB_TOKEN=synthetic-token");
  h.fake.written.set("/ws/orchestrator.yaml", {
    codeHost: { apiUrl: "file:///tmp" },
  });
  expect(await h.run()).toBe(2);
  expect(h.operations).toEqual([]);
});

test("restarts only after the code settings are saved and validated", async () => {
  const h = setup();
  h.fake.written.set("/ws/.env", "QUATILO_GITHUB_TOKEN=synthetic-token");
  h.fake.written.set("/ws/orchestrator.yaml", {
    codeHost: { apiUrl: "http://127.0.0.1:1234" },
  });
  expect(await h.run()).toBe(0);
  expect(h.saved).toEqual([
    {
      auth: { kind: "token", token: "synthetic-token" },
      apiUrl: "http://127.0.0.1:1234",
    },
  ]);
  expect(h.operations).toEqual(["save", "restart", "clean"]);
  expect(h.reports.join("\n")).not.toContain("synthetic-token");
});

test("reports validation and restart failures without cleaning credentials early", async () => {
  const rejected = setup({ problems: ["invalid configuration"] });
  const blocked = setup({ restart: false });
  for (const h of [rejected, blocked])
    h.fake.written.set("/ws/.env", "QUATILO_GITHUB_TOKEN=synthetic-token");
  expect(await rejected.run()).toBe(2);
  expect(rejected.operations).toEqual(["save"]);
  expect(await blocked.run()).toBe(1);
  expect(blocked.operations).toEqual(["save", "restart"]);
  expect(blocked.reports).toEqual([
    expect.stringContaining("saved, but the restart could not be verified"),
  ]);
});
