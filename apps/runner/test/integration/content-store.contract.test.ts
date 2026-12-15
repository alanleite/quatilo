import { recreateDatabase } from "../../../../scripts/integration/test-reset.ts";
// The folder content store on the real disk, through the same contract suite
// as the fake, plus its layout: `<store>/sha256/<hex>`, with temporary files
// in the same folder.

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import postgres from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import { createFolderContentStore } from "../../src/adapters/folder-content-store.ts";
import { createPostgresContentStore } from "../../src/adapters/postgres-content-store.ts";
import { contentStoreSuite } from "../../src/testing/content-store.contract.ts";
import { integrationFile } from "./setup.ts";

const file = integrationFile("content-store", { containers: false });
const made: string[] = [];
let counter = 0;
afterEach(() => {
  for (const path of made.splice(0))
    rmSync(path, { recursive: true, force: true });
});

const newStore = () => {
  counter += 1;
  const folder = join(file.folder(), `store-${counter}`);
  mkdirSync(folder, { recursive: true });
  made.push(folder);
  return folder;
};

const hexOf = (bytes: Uint8Array) =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

contentStoreSuite("folder", async () => {
  const folder = newStore();
  const hashes = join(folder, "sha256");
  return {
    store: createFolderContentStore(folder),
    interrupted: createFolderContentStore(folder, {
      beforeRename: () => {
        throw new Error("interrupted before the rename");
      },
    }),
    plant: async (hash, bytes) => {
      mkdirSync(hashes, { recursive: true });
      writeFileSync(join(hashes, hash.slice("sha256:".length)), bytes);
    },
    names: async () =>
      existsSync(hashes) ? readdirSync(hashes).toSorted() : [],
  };
});

describe("folder content store layout", () => {
  test("content lives at <store>/sha256/<hex>, its temporary file beside it", async () => {
    const folder = newStore();
    const temps: string[] = [];
    const store = createFolderContentStore(folder, {
      beforeRename: (temp) => {
        temps.push(temp);
      },
    });
    const bytes = new TextEncoder().encode("layout");
    expect(await store.write(bytes)).toEqual({
      kind: "written",
      hash: `sha256:${hexOf(bytes)}`,
    });
    expect(existsSync(join(folder, "sha256", hexOf(bytes)))).toBe(true);
    expect(readdirSync(folder)).toEqual(["sha256"]);
    expect(temps.length).toBe(1);
    expect(dirname(temps[0] ?? "")).toBe(join(folder, "sha256"));
    expect(existsSync(temps[0] ?? "")).toBe(false);
  });

  test("a file at the store's root under a hex name is not the store's content", async () => {
    const folder = newStore();
    const bytes = new TextEncoder().encode("old layout");
    writeFileSync(join(folder, hexOf(bytes)), bytes);
    expect(
      await createFolderContentStore(folder).read(`sha256:${hexOf(bytes)}`),
    ).toEqual({ kind: "missing" });
  });
});

// The PostgreSQL content store (spec 005, FR-017, CI-005): the same suite.
const sql = postgres(databaseUrl(), { max: 2, onnotice: () => {} });
afterAll(async () => {
  await sql.end({ timeout: 5 });
});

contentStoreSuite("PostgreSQL", async () => {
  await recreateDatabase(sql);
  return {
    store: createPostgresContentStore(sql),
    interrupted: createPostgresContentStore(sql, {
      beforeCommit: () => {
        throw new Error("interrupted before the commit");
      },
    }),
    plant: async (hash, bytes) => {
      await sql`insert into quatilo.contents (hash, bytes, size)
        values (${hash}, ${Buffer.from(bytes)}, ${bytes.byteLength})`;
    },
    names: async () =>
      (
        await sql<{ hex: string }[]>`
          select substr(hash, 8) as hex from quatilo.contents order by hash`
      ).map((row) => row.hex),
  };
});
