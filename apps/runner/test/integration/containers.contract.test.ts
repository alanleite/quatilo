// Docker through the same contract suite as the fake containers.

import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  createDockerContainers,
  runArgs,
} from "../../src/adapters/docker-containers.ts";
import type { ContainerSpec } from "../../src/domain/container-spec.ts";
import { containersSuite } from "../../src/testing/containers.contract.ts";
import {
  missingImage,
  pinnedImage,
  testConfig,
  testSpec,
  uniqueRunId,
} from "../fixtures/requests.ts";
import {
  dockerExecutable,
  dockerLanAddress,
  expectControlGated,
  expectPreviewClosed,
  previewLoopback,
  previewReadiness,
  previewUrl,
  servePreview,
} from "./preview-http.ts";
import {
  fixtureWorkspace,
  integrationFile,
  realDockerCommand,
} from "./setup.ts";

const file = integrationFile("containers", { credentials: false });
const made: string[] = [];
afterEach(() => {
  for (const path of made.splice(0))
    rmSync(path, { recursive: true, force: true });
});

const docker = createDockerContainers(realDockerCommand);
const specFor = (overrides: Partial<ContainerSpec> = {}) => {
  const runId = uniqueRunId("ct");
  const runFolder = join(file.folder(), runId);
  const secrets = join(file.folder(), `${runId}-secrets`);
  for (const dir of [
    join(runFolder, "versions"),
    join(runFolder, "input"),
    join(runFolder, "output"),
    secrets,
  ])
    mkdirSync(dir, { recursive: true });
  writeFileSync(join(runFolder, "input", "input.json"), "null");
  made.push(runFolder, secrets);
  return {
    ...testSpec({
      runId,
      runFolder,
      workspace: fixtureWorkspace,
      config: testConfig({
        credentialsFolder: secrets,
        memoryMiB: 512,
        cpus: 1.5,
        processLimit: 200,
      }),
    }),
    ...overrides,
  };
};

containersSuite("docker", async () => ({
  containers: docker,
  image: pinnedImage,
  missingImage,
  spec: specFor,
}));

test("Docker binds preview ports to the configured LAN address and never moves the control port", () => {
  const published = (args: readonly string[]) =>
    args.flatMap((arg, i) => (arg === "--publish" ? [args[i + 1]] : []));
  const spec = specFor();
  expect(published(runArgs(spec))).toEqual(["127.0.0.1::4096"]);
  expect(
    published(
      runArgs(
        {
          ...spec,
          preview: { host: "10.42.0.216", ports: [3000, 5173] },
        },
        ["opencode"],
      ),
    ),
  ).toEqual(["127.0.0.1::4096", "10.42.0.216::3000", "10.42.0.216::5173"]);
});

const previewTestTimeoutMs = 30_000;
test(
  "concurrent previews serve their assigned LAN URLs until removal",
  async () => {
    const deadline = previewReadiness(previewTestTimeoutMs);
    const host = await dockerLanAddress(deadline);
    const specs = [specFor(), specFor()].map((spec) => ({
      ...spec,
      preview: { ...previewLoopback, host },
      plainEnv: { ...spec.plainEnv, QUATILO_PREVIEW_URL_3000: "unassigned" },
    }));
    try {
      const started = await Promise.all(
        specs.map((spec) => docker.start(spec)),
      );
      const endpoints = await Promise.all(
        specs.map(async (spec, i) => {
          const result = started[i];
          if (result?.kind !== "started")
            throw new Error(JSON.stringify(result));
          const [app, other] = await Promise.all([
            previewUrl(spec.name, 3000, host),
            previewUrl(spec.name, 5173, host),
          ]);
          expect([app, other]).not.toContain(result.endpoint);
          const versionMount = spec.mounts.find(
            (mount) => mount.target === "/run/versions",
          );
          if (!versionMount) throw new Error("missing versions mount");
          const body = await servePreview(
            spec.name,
            versionMount.source,
            app,
            deadline,
          );
          expect(body).toBe(`${spec.name} ${app} ${other}`);
          return app;
        }),
      );
      expect(new Set(endpoints).size).toBe(specs.length);
      for (const [i, spec] of specs.entries()) {
        expect(await docker.remove(spec.name)).toBe("removed");
        const endpoint = endpoints[i];
        if (!endpoint) throw new Error("missing preview endpoint");
        await expectPreviewClosed(endpoint);
      }
    } finally {
      await Promise.all(specs.map((spec) => docker.remove(spec.name)));
    }
  },
  previewTestTimeoutMs,
);

test.each([
  [
    "mapping",
    `if [ "$2" = inspect ]; then printf '[{"NetworkSettings":{"Ports":{"4096/tcp":[{"HostIp":"127.0.0.1","HostPort":"49152"}]}}}]'; exit 0; fi`,
    "no verified preview port",
  ],
  [
    "handoff",
    `if [ "$2" = exec ]; then exit 1; fi`,
    "cannot pass preview URLs to the container",
  ],
] as const)(
  "a failed preview %s keeps the entrypoint gated",
  async (_case, failure, reason) => {
    const spec = specFor({ preview: previewLoopback });
    const failing = createDockerContainers({
      ...realDockerCommand,
      command: [
        "sh",
        "-c",
        `${failure}; exec "$@"`,
        "preview-docker",
        dockerExecutable,
      ],
    });
    try {
      expect(await failing.start(spec)).toEqual({
        kind: "start-failed",
        reason,
      });
      expect(await docker.state(spec.name)).toMatchObject({ kind: "running" });
      await expectControlGated(await previewUrl(spec.name, spec.port));
    } finally {
      await docker.remove(spec.name);
    }
  },
  30_000,
);

test("the session image is OpenCode's official image by digest, with no Node and no Claude Code (spec 005, SC-009)", () => {
  const probe = spawnSync("docker", [
    "run",
    "--rm",
    "--pull",
    "never",
    "--entrypoint",
    "sh",
    pinnedImage,
    "-c",
    "command -v opencode; command -v node; command -v claude; true",
  ]);
  expect(probe.status).toBe(0);
  expect(String(probe.stdout).trim().split("\n")).toEqual([
    "/usr/local/bin/opencode",
  ]);
});
