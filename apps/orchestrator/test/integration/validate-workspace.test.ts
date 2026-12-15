import { expect, test } from "bun:test";
import {
  cp,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { prepareExampleLaunch } from "../../../../scripts/prepare-example-launch.ts";
import { createCapabilityPlugins } from "../../src/adapters/capability-plugins.ts";

test("candidate validation reports configuration errors without PostgreSQL", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-orchestrator-validate-"));
  try {
    await writeFile(join(root, "orchestrator.yaml"), "mergePollSeconds: -1\n");
    const child = Bun.spawn(
      [
        "bun",
        "--no-env-file",
        resolve(import.meta.dir, "../../src/main.ts"),
        "validate",
        "--workspace",
        root,
      ],
      { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" },
    );
    const error = await new Response(child.stderr).text();
    expect(await child.exited).toBe(2);
    expect(error).toContain("orchestrator.yaml");
    expect(error).toContain("mergePollSeconds");
    expect(error).not.toContain("DATABASE_URL");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the example installs five disk providers and confirms only fresh resources", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-example-launch-"));
  const workspace = join(root, "workspace");
  const validate = async () => {
    const child = Bun.spawn(
      [
        "bun",
        "--no-env-file",
        resolve(import.meta.dir, "../../src/main.ts"),
        "validate",
        "--workspace",
        workspace,
      ],
      { env: { PATH: process.env.PATH }, stdout: "ignore", stderr: "pipe" },
    );
    const error = await new Response(child.stderr).text();
    return { exit: await child.exited, error };
  };
  try {
    await cp(
      resolve(import.meta.dir, "../../../../examples/workspace"),
      workspace,
      {
        recursive: true,
        filter: (path) =>
          !/(?:^|\/)(?:\.env(?:\.|$)|node_modules$)/i.test(path),
      },
    );
    expect(await validate()).toEqual({
      exit: 2,
      error: expect.stringContaining("plugins/plugins.yaml"),
    });
    const state = join(root, "state");
    const vars = await prepareExampleLaunch(workspace, state);
    expect(await validate()).toEqual({ exit: 0, error: "" });
    let now = () => new Date().toISOString();
    const host = await createCapabilityPlugins(workspace, vars, {
      now: () => now(),
    });
    const scope = { service: "api", environment: "test" };
    const freshness = {
      maxAgeMs: 60_000,
      now: vars.ALERTS_TIME,
      operation: "exists",
    };
    expect(
      await host.invoke({
        ...freshness,
        capability: "flags",
        data: { flag: "checkout", environment: "test" },
      }),
    ).toMatchObject({ kind: "ok", data: { existence: "present" } });
    for (const metric of ["orders", "errors", "api-errors", "absent"]) {
      expect(
        await host.invoke({
          ...freshness,
          capability: "metrics",
          data: { ...scope, metric },
        }),
      ).toMatchObject({
        kind: "ok",
        data: { existence: metric === "absent" ? "absent" : "present" },
      });
    }
    now = () => new Date(Date.parse(freshness.now) + 60_001).toISOString();
    expect(
      await host.invoke({
        ...freshness,
        now: now(),
        capability: "metrics",
        data: { ...scope, metric: "orders" },
      }),
    ).toMatchObject({ kind: "hold", reason: "stale" });
    const external = await realpath(state);
    expect(
      Object.entries(vars)
        .filter(([key]) => key !== "ALERTS_TIME")
        .every(([, path]) => path.startsWith(`${external}/`)),
    ).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("candidate validation refuses a broken optional configuration link", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-orchestrator-validate-"));
  try {
    await symlink(join(root, "missing"), join(root, "orchestrator.yaml"));
    await symlink(join(root, "missing-folder"), join(root, "services"));
    await symlink(join(root, "missing-env"), join(root, ".env"));
    const child = Bun.spawn(
      [
        "bun",
        "--no-env-file",
        resolve(import.meta.dir, "../../src/main.ts"),
        "validate",
        "--workspace",
        root,
      ],
      { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" },
    );
    const error = await new Response(child.stderr).text();
    expect(await child.exited).toBe(2);
    expect(error).toContain("orchestrator.yaml");
    expect(error).toContain("services");
    expect(error).toContain(".env cannot be read");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
