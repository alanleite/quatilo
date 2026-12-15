import { expect, test } from "bun:test";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("candidate web validates navigation without starting a server", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-web-validate-"));
  try {
    const file = join(root, "studio-navigation.json");
    await writeFile(file, '{"version": 999}');
    const run = async () => {
      const child = Bun.spawn(
        [
          "bun",
          "--no-env-file",
          resolve(import.meta.dir, "../../src/main.ts"),
          "validate",
          "--studio",
          "http://127.0.0.1:1",
          "--workspace",
          root,
        ],
        { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" },
      );
      const error = await new Response(child.stderr).text();
      return { exit: await child.exited, error };
    };
    const invalid = await run();
    expect(invalid.exit).toBe(2);
    expect(invalid.error).toContain("studio-navigation.json");
    expect(invalid.error).toContain("version");
    await rm(file);
    expect(await run()).toEqual({ exit: 0, error: "" });
    await symlink(join(root, "missing.json"), file);
    const broken = await run();
    expect(broken.exit).toBe(2);
    expect(broken.error).toContain("studio-navigation.json");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
