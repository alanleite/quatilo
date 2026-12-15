import { afterAll, beforeAll, expect, test } from "bun:test";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { postgresFactStore, type WrittenFact } from "@quatilo/fact-log";
import { approvedChange } from "../../src/testing/fixtures.ts";
import { admin, recreate, urlAs } from "./setup.ts";

const sql = admin();
const root = await mkdtemp(join(tmpdir(), "quatilo-invalid-history-"));
const workspace = join(root, "workspace");
beforeAll(() =>
  cp(resolve(import.meta.dir, "../../../../examples/workspace"), workspace, {
    recursive: true,
    filter: (path) =>
      !/(?:^|\/)(?:\.env(?:\.|$)|node_modules$|plugins$)/i.test(path),
  }),
);
afterAll(() => rm(root, { recursive: true, force: true }));

for (const [label, change, category] of [
  [
    "invalid payload",
    { payload: { secret: "secret-must-not-be-logged" } },
    "invalid-payload",
  ],
  ["unknown version", { version: 999 }, "unknown-version"],
] as const) {
  test(`the serve process stops on ${label} in artifact history`, async () => {
    await recreate();
    const store = postgresFactStore(sql);
    const artifact = crypto.randomUUID();
    await sql`insert into quatilo.artifacts (id, created_by, created_at)
      values (${artifact}, 'ana', now())`;
    const events = approvedChange(artifact);
    const first = events[0];
    const last = events.at(-1);
    if (!first || !last) throw new Error("missing fixture");
    const invalid = { ...first, ...change };
    const order = await store.transaction(async (tx) => {
      const appended = await store.append(tx, [
        invalid as unknown as WrittenFact,
      ]);
      if (!appended.ok) throw new Error("fixture insert refused");
      await store.lockPosition(tx, "orchestrator");
      await store.movePosition(
        tx,
        "orchestrator",
        appended.appended[0]?.order ?? 0,
      );
      await store.append(tx, [last as unknown as WrittenFact]);
      return { commit: true, result: appended.appended[0]?.order ?? 0 };
    });
    const proc = Bun.spawn(
      [
        "bun",
        resolve(import.meta.dir, "../../src/main.ts"),
        "serve",
        "--workspace",
        workspace,
      ],
      {
        env: { ...process.env, DATABASE_URL: urlAs("components") },
        stdout: "ignore",
        stderr: "pipe",
      },
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const exited = await Promise.race([
      proc.exited,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          proc.kill();
          reject(new Error("orchestrator did not stop"));
        }, 10_000);
      }),
    ]).finally(() => clearTimeout(timer));
    const log = await new Response(proc.stderr).text();
    expect(exited).toBe(1);
    expect(log).toContain(category);
    expect(log).toContain(String(first.id));
    expect(log).not.toContain("secret-must-not-be-logged");
    const position = await store.transaction(async (tx) => ({
      commit: false,
      result: await store.lockPosition(tx, "orchestrator"),
    }));
    expect(position).toBe(order);
  }, 20_000);
}
