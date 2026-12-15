import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";

test("builds two installable experiment packages without overwriting a directory", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-experiments-build-"));
  const output = join(root, "packages");
  try {
    const run = () =>
      Bun.spawn(
        [process.execPath, "scripts/build-experiment-plugins.ts", output],
        { stdout: "ignore", stderr: "ignore" },
      ).exited;
    expect(await run()).toBe(0);
    for (const kind of ["disk", "mock"]) {
      const manifest = JSON.parse(
        await readFile(
          join(output, `experiment-${kind}`, "package.json"),
          "utf8",
        ),
      );
      expect(manifest.quatilo.capability).toBe("experiments");
      expect(manifest.quatilo.version).toBe(1);
      expect(
        await readFile(
          join(output, `experiment-${kind}`, manifest.quatilo.entry),
          "utf8",
        ),
      ).not.toBeEmpty();
    }
    expect(await run()).not.toBe(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
