import { expect, test } from "bun:test";
import { legacyLaunchers, releaseBuildCommands } from "./release-build.ts";

test("compiles one executable with both prebuilt page assets and the workspace template", () => {
  const commands = releaseBuildCommands("/repo", "/out", "linux-x64");
  expect(commands).toHaveLength(4);
  expect(commands.slice(0, 3)).toEqual([
    [
      "bun",
      "--no-env-file",
      "/repo/apps/studio-web/src/main.ts",
      "build-assets",
      "/out/quatilo-studio-web-bundle.json",
      "/out/quatilo-studio-web-bundle.json.metafile.json",
    ],
    [
      "bun",
      "--no-env-file",
      "/repo/apps/dashboard/src/main.ts",
      "build-assets",
      "/out/quatilo-dashboard-page.html",
      "/out/quatilo-dashboard-page.html.metafile.json",
    ],
    [
      "bun",
      "--no-env-file",
      "/repo/apps/cli/src/main.ts",
      "build-assets",
      "/out/quatilo-workspace-template.json",
      "/out/quatilo-workspace-template.json.metafile.json",
    ],
  ]);
  expect(commands[3]).toEqual([
    "bun",
    "build",
    "--compile",
    "--no-compile-autoload-dotenv",
    "--no-compile-autoload-bunfig",
    "--target=bun-linux-x64-baseline",
    "--outfile=/out/quatilo",
    "--metafile=/out/quatilo.metafile.json",
    "--asset=/out/quatilo-studio-web-bundle.json",
    "--asset=/out/quatilo-dashboard-page.html",
    "--asset=/out/quatilo-workspace-template.json",
    "--define=QUATILO_BUNDLED=true",
    '--define=QUATILO_RELEASE_REPOSITORY="alanleite/quatilo"',
    "--define=QUATILO_PRIVATE_RELEASE=false",
    "/repo/scripts/release-entry.ts",
  ]);
  expect(releaseBuildCommands("/repo", "/out", "darwin-arm64")[3]).toContain(
    "--target=bun-darwin-arm64",
  );
});

test("legacy manifest paths still launch the sibling binary without rewriting arguments", () => {
  const exec = `#!/bin/sh\nexec "\${0%/*}/quatilo"`;
  expect(Object.fromEntries(legacyLaunchers())).toEqual({
    studio: `${exec} component studio "$@"\n`,
    orchestrator: `${exec} component orchestrator "$@"\n`,
    runner: `${exec} component runner "$@"\n`,
    "studio-web": `${exec} component studio-web "$@"\n`,
    dashboard: `${exec} component dashboard "$@"\n`,
    "db-prepare": `${exec} db prepare "$@"\n`,
  });
});

test("uses the supplied runtime for all and only standalone executables", () => {
  const runtime = "--compile-executable-path=/custom runtime/bun";
  const commands = releaseBuildCommands(
    "/repo",
    "/out",
    "darwin-arm64",
    "/custom runtime/bun",
  );
  expect(commands.filter((command) => command.includes(runtime))).toEqual(
    commands.slice(3),
  );
});

test("the private publishing workflow stamps its own repository on the CLI", () => {
  const commands = releaseBuildCommands(
    "/repo",
    "/out",
    "linux-x64",
    undefined,
    { repository: "example/quatilo", private: true },
  );
  expect(commands[3]).toContain(
    '--define=QUATILO_RELEASE_REPOSITORY="example/quatilo"',
  );
  expect(commands[3]).toContain("--define=QUATILO_PRIVATE_RELEASE=true");
});

test("cross-compiles the Linux arm64 CLI with the glibc target", () => {
  expect(releaseBuildCommands("/repo", "/out", "linux-arm64")[3]).toContain(
    "--target=bun-linux-arm64",
  );
});

test("the release workflow stamps the version, commit and time it builds", () => {
  const identity = {
    version: "v0.1.0",
    commit: "a".repeat(40),
    timestamp: "2026-12-15T12:00:00Z",
  };
  const command = releaseBuildCommands(
    "/repo",
    "/out",
    "linux-x64",
    undefined,
    {
      repository: "alanleite/quatilo",
      private: false,
      identity,
    },
  )[3];
  expect(command).toContain('--define=QUATILO_VERSION="v0.1.0"');
  expect(command).toContain(`--define=QUATILO_COMMIT="${identity.commit}"`);
  expect(command).toContain(
    '--define=QUATILO_TIMESTAMP="2026-12-15T12:00:00Z"',
  );
  expect(command.at(-1)).toBe("/repo/scripts/release-entry.ts");
  const build = releaseBuildCommands("/repo", "/out", "linux-x64", undefined, {
    repository: "alanleite/quatilo",
    private: false,
    identity: { ...identity, version: "" },
  })[3];
  expect(build).toContain('--define=QUATILO_VERSION=""');
});
