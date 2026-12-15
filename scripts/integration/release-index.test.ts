import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  fingerprint,
  releasePlatforms,
  releasePrograms,
  schemaFiles,
} from "@quatilo/release-schema";

test("release index CLI creates a new file and never overwrites an existing one", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-index-"));
  try {
    const entries = Object.fromEntries(
      [...releasePrograms, ...schemaFiles].map((name) => [name, name]),
    );
    const archive = await new Bun.Archive(entries, {
      compress: "gzip",
    }).bytes();
    const hashes = Object.fromEntries(
      Object.entries(entries).map(([name, value]) => [
        name,
        `sha256:${new Bun.CryptoHasher("sha256").update(value).digest("hex")}`,
      ]),
    );
    const args: string[] = [];
    for (const platform of releasePlatforms) {
      const manifest = join(root, `${platform}.json`);
      const bundle = join(root, `${platform}.tar.gz`);
      await writeFile(
        manifest,
        JSON.stringify({
          platform,
          commit: "a".repeat(40),
          timestamp: "2026-12-11T12:00:00Z",
          schema: fingerprint(
            schemaFiles.map((file) => ({ file, text: file })),
          ),
          files: hashes,
        }),
      );
      await writeFile(bundle, archive);
      args.push(manifest, bundle);
    }
    const output = join(root, "release.json");
    const run = () =>
      Bun.spawn(
        [
          "bun",
          "--no-env-file",
          resolve(import.meta.dir, "../release-index.ts"),
          ...args,
          output,
        ],
        { stdout: "ignore", stderr: "pipe" },
      );
    const first = run();
    expect(await first.exited).toBe(0);
    const before = await readFile(output, "utf8");
    expect(JSON.parse(before).commit).toBe("a".repeat(40));
    expect(JSON.parse(before).bundles["linux-arm64"].archive).toBe(
      "quatilo-linux-arm64.tar.gz",
    );
    const second = run();
    expect(await second.exited).toBe(1);
    expect(await readFile(output, "utf8")).toBe(before);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
