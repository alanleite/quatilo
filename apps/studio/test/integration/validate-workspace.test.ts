import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const run = async (workspace: string) => {
  const child = Bun.spawn(
    [
      "bun",
      "--no-env-file",
      resolve(import.meta.dir, "../../src/main.ts"),
      "validate",
      "--workspace",
      workspace,
    ],
    { env: { PATH: process.env.PATH }, stdout: "pipe", stderr: "pipe" },
  );
  const error = await new Response(child.stderr).text();
  return { exit: await child.exited, error };
};

test("candidate Studio reports invalid workspace without PostgreSQL", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-studio-validate-"));
  try {
    await writeFile(join(root, "catalog.yaml"), "version: 999\n");
    await writeFile(join(root, "teams"), "not a folder");
    const result = await run(root);
    expect(result.exit).toBe(2);
    expect(result.error).toContain("catalog");
    expect(result.error).toContain("teams");
    expect(result.error).not.toContain("DATABASE_URL");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("candidate Studio accepts the example workspace without PostgreSQL", async () => {
  expect(
    await run(resolve(import.meta.dir, "../../../../examples/workspace")),
  ).toEqual({
    exit: 0,
    error: "",
  });
});
