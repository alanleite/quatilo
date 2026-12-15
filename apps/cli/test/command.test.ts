import { describe, expect, test } from "bun:test";
import {
  folders,
  isArgumentsRefused,
  parseCommand,
  shellWord,
} from "../src/domain/command.ts";

describe("quatilo arguments", () => {
  test("lifecycle commands accept only their own options", () => {
    expect(parseCommand(["status"])).toEqual({ command: "status", data: null });
    expect(parseCommand(["uninstall", "--data", "install"])).toEqual({
      command: "uninstall",
      data: "install",
    });
    expect(
      parseCommand([
        "logs",
        "--follow",
        "studio",
        "--lines",
        "25",
        "--data",
        "install",
      ]),
    ).toEqual({
      command: "logs",
      service: "studio",
      follow: true,
      lines: 25,
      data: "install",
    });
    expect(parseCommand(["logs", "--rotate", "--data", "install"])).toEqual({
      command: "rotate-logs",
      data: "install",
    });
    for (const argv of [
      ["status", "--data", ""],
      ["status", "studio"],
      ["uninstall", "--purge"],
      ["uninstall", "--force"],
      ["logs"],
      ["logs", "studio", "--follow", "--follow"],
      ["logs", "studio", "--lines", "0"],
      ["logs", "studio", "--lines", "1.5"],
      ["logs", "studio", "--lines", "100001"],
      ["logs", "--rotate", "studio"],
      ["logs", "--rotate", "--lines", "10"],
      ["logs", "--rotate", "--follow"],
      ["logs", "studio", "--data", "--follow"],
    ])
      expect(isArgumentsRefused(parseCommand(argv))).toBe(true);
  });
  test("upgrade accepts an explicit force and installation folder", () => {
    expect(parseCommand(["upgrade"])).toEqual({
      command: "upgrade",
      data: null,
      from: null,
      force: false,
    });
    expect(parseCommand(["upgrade", "--force", "--data", "d"])).toEqual({
      command: "upgrade",
      data: "d",
      from: null,
      force: true,
    });
    for (const argv of [
      ["upgrade", "--force", "--force"],
      ["upgrade", "--force", "yes"],
      ["upgrade", "--data", "--force"],
      ["upgrade", "--data", "--force", "d"],
      ["upgrade", "--other", "value"],
    ])
      expect(isArgumentsRefused(parseCommand(argv))).toBe(true);
  });
  test("upgrade accepts only one nonempty source folder", () => {
    expect(
      parseCommand(["upgrade", "--data", "d", "--from", "bundle", "--force"]),
    ).toEqual({
      command: "upgrade",
      data: "d",
      from: "bundle",
      force: true,
    });
    for (const args of [
      ["--from"],
      ["--from", ""],
      ["--from", "--force", "bundle"],
      ["--from", "a", "--from", "b"],
    ])
      expect(isArgumentsRefused(parseCommand(["upgrade", ...args]))).toBe(true);
  });
  test("upgrade follows a channel or installs an exact version", () => {
    const commit = "a".repeat(40);
    expect(parseCommand(["upgrade", "--channel", "test"])).toEqual({
      command: "upgrade",
      data: null,
      from: null,
      force: false,
      channel: "test",
    });
    expect(
      parseCommand(["upgrade", "--version", "v0.1.0", "--data", "d"]),
    ).toEqual({
      command: "upgrade",
      data: "d",
      from: null,
      force: false,
      version: "v0.1.0",
    });
    expect(
      parseCommand(["upgrade", "--version", `release-${commit}`]),
    ).toMatchObject({
      version: `release-${commit}`,
    });
    for (const args of [
      ["--channel", "beta"],
      ["--channel", ""],
      ["--channel"],
      ["--channel", "--force", "test"],
      ["--version", "0.1.0"],
      ["--version", "v0.1"],
      ["--version", "v0.1.0-rc.1"],
      ["--version", "release-abc"],
      ["--version", "--force", "v0.1.0"],
      ["--channel", "test", "--version", "v0.1.0"],
      ["--channel", "stable", "--from", "bundle"],
      ["--version", "v0.1.0", "--from", "bundle"],
      ["--channel", "test", "--channel", "stable"],
    ])
      expect(isArgumentsRefused(parseCommand(["upgrade", ...args]))).toBe(true);
  });
  test("upgrade can turn the Studio web app off, never on", () => {
    expect(
      parseCommand([
        "upgrade",
        "--data",
        "d",
        "--from",
        "bundle",
        "--studio-web",
        "off",
      ]),
    ).toEqual({
      command: "upgrade",
      data: "d",
      from: "bundle",
      force: false,
      studioWebOff: true,
    });
    for (const args of [
      ["--studio-web"],
      ["--studio-web", "on"],
      ["--studio-web", ""],
      ["--studio-web", "--force", "off"],
      ["--studio-web", "off", "--studio-web", "off"],
    ])
      expect(isArgumentsRefused(parseCommand(["upgrade", ...args]))).toBe(true);
  });
  test("--version stands alone", () => {
    expect(parseCommand(["--version"])).toEqual({ command: "version" });
    expect(isArgumentsRefused(parseCommand(["--version", "extra"]))).toBe(true);
  });
  test("up with its defaults", () => {
    expect(
      parseCommand(["up", "--workspace", "w", "--credentials", "c"]),
    ).toEqual({
      command: "up",
      workspace: "w",
      credentials: "c",
      data: null,
      port: 4310,
      databasePort: 55433,
      webPort: 4320,
      webHost: "127.0.0.1",
      studioWeb: true,
    });
    expect(
      parseCommand([
        "up",
        "--workspace",
        "w",
        "--credentials",
        "c",
        "--web-port",
        "4380",
        "--web-host",
        "192.0.2.10",
      ]),
    ).toMatchObject({ webPort: 4380, webHost: "192.0.2.10" });
  });
  test("up and install run the Studio web app unless --no-studio-web turns it off", () => {
    for (const command of ["up", "install"])
      expect(
        parseCommand([
          command,
          "--no-studio-web",
          "--workspace",
          "w",
          "--credentials",
          "c",
          "--web-port",
          "4380",
        ]),
      ).toMatchObject({ command, studioWeb: false, webPort: 4380 });
    expect(
      parseCommand([
        "install",
        "--workspace",
        "w",
        "--credentials",
        "c",
        "--port",
        "4320",
        "--no-studio-web",
      ]),
    ).toMatchObject({ port: 4320, webPort: 4320, studioWeb: false });
    expect(
      parseCommand([
        "install",
        "--workspace",
        "w",
        "--credentials",
        "c",
        "--no-studio-web",
        "--no-dashboard",
      ]),
    ).toMatchObject({ kind: "arguments-refused" });
    for (const argv of [
      ["--no-studio-web", "--no-studio-web"],
      ["--data", "--no-studio-web"],
      ["--no-studio-web", "off"],
    ])
      expect(
        isArgumentsRefused(
          parseCommand([
            "up",
            "--workspace",
            "w",
            "--credentials",
            "c",
            ...argv,
          ]),
        ),
      ).toBe(true);
  });
  test("configure turns the Studio web app off or on, with its address only when on", () => {
    expect(parseCommand(["configure", "--studio-web", "off"])).toEqual({
      command: "configure",
      data: null,
      service: { program: "studio-web", state: "off" },
    });
    expect(
      parseCommand([
        "configure",
        "--data",
        "d",
        "--studio-web",
        "on",
        "--web-host",
        "::",
        "--web-port",
        "4390",
      ]),
    ).toEqual({
      command: "configure",
      data: "d",
      service: { program: "studio-web", state: "on", host: "::", port: 4390 },
    });
    for (const args of [
      ["--studio-web"],
      ["--studio-web", "yes"],
      ["--studio-web", "off", "--web-port", "4390"],
      ["--web-host", "127.0.0.1"],
      ["--studio-web", "on", "--web-host", "192.0.2.10"],
      ["--studio-web", "on", "--web-port", "0"],
      ["--studio-web", "on", "--preview-host", "10.0.0.5"],
      ["--studio-web", "on", "--studio-web", "off"],
      ["--studio-web", "on", "--release-repository", "o/r"],
      ["--dashboard", "off"],
      ["--studio-web", "on", "--dashboard-port", "4361"],
    ])
      expect(isArgumentsRefused(parseCommand(["configure", ...args]))).toBe(
        true,
      );
  });
  test("user add with a data folder", () => {
    expect(parseCommand(["user", "add", "ana", "--data", "d"])).toEqual({
      command: "user-add",
      username: "ana",
      data: "d",
    });
  });
  test("install accepts a private Runner preview address", () => {
    const install = ["install", "--workspace", "w", "--credentials", "c"];
    expect(
      parseCommand([...install, "--preview-host", "10.42.0.216"]),
    ).toMatchObject({
      command: "install",
      previewHost: "10.42.0.216",
    });
    expect(parseCommand(install)).not.toHaveProperty("previewHost");
    for (const host of [
      "0.0.0.0",
      "127.0.0.1",
      "169.254.1.2",
      "192.0.2.1",
      "::1",
      "10.42.0.999",
      "",
    ])
      expect(
        isArgumentsRefused(parseCommand([...install, "--preview-host", host])),
      ).toBe(true);
    expect(
      isArgumentsRefused(
        parseCommand([
          "up",
          ...install.slice(1),
          "--preview-host",
          "10.42.0.216",
        ]),
      ),
    ).toBe(true);
  });
  test("only install accepts a distinct dashboard port", () => {
    const args = ["--workspace", "w", "--credentials", "c"];
    expect(parseCommand(["install", ...args])).toMatchObject({
      dashboardPort: 4360,
    });
    expect(
      parseCommand(["install", ...args, "--dashboard-port", "4362"]),
    ).toMatchObject({ dashboardPort: 4362 });
    for (const port of ["0", "65536", "4310", "4320", "55433"])
      expect(
        isArgumentsRefused(
          parseCommand(["install", ...args, "--dashboard-port", port]),
        ),
      ).toBe(true);
    expect(
      isArgumentsRefused(
        parseCommand(["up", ...args, "--dashboard-port", "4362"]),
      ),
    ).toBe(true);
  });
  test("selects a release repository for install and configure only", () => {
    const install = ["install", "--workspace", "w", "--credentials", "c"];
    const option = ["--release-repository", "example/quatilo"];
    expect(parseCommand([...install, ...option])).toMatchObject({
      releaseRepository: "example/quatilo",
    });
    expect(parseCommand(["configure", ...option])).toMatchObject({
      releaseRepository: "example/quatilo",
    });
    for (const args of [
      ["up", ...install.slice(1), ...option],
      [
        "configure",
        "--release-repository",
        "https://github.com/example/quatilo",
      ],
      ["configure", "--release-repository", "example/.."],
      ["configure", ...option, ...option],
    ])
      expect(isArgumentsRefused(parseCommand(args))).toBe(true);
  });
  test("user password with a data folder, the password never an argument", () => {
    expect(parseCommand(["user", "password", "ana", "--data", "d"])).toEqual({
      command: "user-password",
      username: "ana",
      data: "d",
    });
    expect(parseCommand(["user", "password", "ana"])).toEqual({
      command: "user-password",
      username: "ana",
      data: null,
    });
  });
  test.each([
    [["user", "password"]],
    [["user", "password", "Ana!"]],
    [["user", "password", "ana", "a-long-password"]],
    [["user", "password", "ana", "--password", "a-long-password"]],
    [["user", "remove", "ana"]],
    [["up", "--workspace", ""]],
    [["up", "--credentials", "", "--workspace", "w"]],
    [["init"]],
    [["init", "a", "b"]],
    [["init", "a", "--data", "d"]],
    [["init", "a", "--demo", "--demo"]],
    [["init", "--demo"]],
    [["up", "--workspace", "w", "--credentials", "c", "--port", "0"]],
    [
      [
        "up",
        "--workspace",
        "w",
        "--credentials",
        "c",
        "--port",
        "5",
        "--database-port",
        "5",
      ],
    ],
    [["up", "--workspace", "w", "--credentials", "c", "--color", "x"]],
    [["up", "--workspace", "w", "--credentials", "c", "--web-port", "4310"]],
    [["up", "--workspace", "w", "--credentials", "c", "--web-port", "x"]],
    [["up", "--workspace", "w", "--credentials", "c", "--web-host"]],
    [["user", "add"]],
    [["user", "add", "Ana!"]],
    [["down"]],
    [[]],
  ])("refuses %j", (argv) => {
    expect(isArgumentsRefused(parseCommand(argv))).toBe(true);
  });
  test("init takes the folder to create", () => {
    expect(parseCommand(["init", "my-company"])).toEqual({
      command: "init",
      folder: "my-company",
      demo: false,
      data: null,
    });
  });
  test.each([
    [["init", "my-company", "--demo"]],
    [["init", "--demo", "my-company"]],
  ])("init %j adds the simulated plugins", (argv) => {
    expect(parseCommand(argv)).toEqual({
      command: "init",
      folder: "my-company",
      demo: true,
      data: null,
    });
  });
  test("up and install may leave the folders to the current folder", () => {
    expect(parseCommand(["up"])).toMatchObject({
      command: "up",
      workspace: null,
      credentials: null,
    });
    expect(parseCommand(["install", "--workspace", "w"])).toMatchObject({
      command: "install",
      workspace: "w",
      credentials: null,
    });
    const none = { workspace: null, credentials: null };
    expect(folders(none, true)).toEqual({
      workspace: "workspace",
      credentials: "credentials",
    });
    expect(folders({ workspace: "w", credentials: null }, true)).toEqual({
      workspace: "w",
      credentials: "credentials",
    });
    expect(folders({ workspace: "w", credentials: "c" }, false)).toEqual({
      workspace: "w",
      credentials: "c",
    });
    const refused = folders({ workspace: "w", credentials: null }, false);
    expect(isArgumentsRefused(refused) && refused.problems[0]).toBe(
      "--credentials is required outside a folder holding workspace and credentials",
    );
    const both = folders(none, false);
    expect(isArgumentsRefused(both) && both.problems.length).toBe(3);
  });
  test("a path in a printed command reads back unchanged in a shell", () => {
    expect(shellWord("/home/ana/.quatilo")).toBe("/home/ana/.quatilo");
    for (const path of [
      "/home/ana/my data",
      "/home/ana/$company",
      "/home/ana/`id`",
      "/home/ana/$(id)",
      "/home/ana/it's",
    ]) {
      const echoed = Bun.spawnSync([
        "sh",
        "-c",
        `printf %s ${shellWord(path)}`,
      ]);
      expect(echoed.stdout.toString()).toBe(path);
    }
  });
});
