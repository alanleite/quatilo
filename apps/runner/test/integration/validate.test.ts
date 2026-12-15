import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pinnedImage } from "../fixtures/requests";

test("candidate Runner validates configuration without PostgreSQL", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-runner-validate-"));
  try {
    const config = join(root, "runner.json");
    await writeFile(config, "{}");
    const child = Bun.spawn(
      [
        "bun",
        "--no-env-file",
        resolve(import.meta.dir, "../../src/main.ts"),
        "validate",
        "--config",
        config,
        "--workspace",
        root,
      ],
      { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" },
    );
    const error = await new Response(child.stderr).text();
    expect(await child.exited).toBe(2);
    expect(error).toContain(config);
    expect(error).toContain("configuration");
    expect(error).not.toContain("DATABASE_URL");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("candidate Runner accepts valid configuration without starting", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-runner-validate-"));
  try {
    const executable = join(root, "runner");
    const build = Bun.spawn(
      [
        "bun",
        "build",
        "--compile",
        `--outfile=${executable}`,
        resolve(import.meta.dir, "../../src/main.ts"),
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    const buildError = await new Response(build.stderr).text();
    if ((await build.exited) !== 0) throw new Error(buildError);
    await mkdir(join(root, ".opencode"));
    await writeFile(join(root, ".opencode", ".gitignore"), "*\n");
    const config = join(root, "runner.json");
    await writeFile(
      config,
      JSON.stringify({
        image: pinnedImage,
        runsFolder: root,
        credentialsFolder: root,
        memoryMiB: 1024,
        cpus: 1,
        processLimit: 256,
        unreachableGraceSeconds: 60,
      }),
    );
    const child = Bun.spawn(
      [executable, "validate", "--config", config, "--workspace", root],
      { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" },
    );
    const error = await new Response(child.stderr).text();
    expect({ exit: await child.exited, error }).toEqual({ exit: 0, error: "" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
