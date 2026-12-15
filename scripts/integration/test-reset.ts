import { spawnSync } from "node:child_process";
import type { Sql } from "postgres";
import {
  migrations,
  type Passwords,
  prepareDatabase,
  schemaChecksum,
  schemaFiles,
} from "../db-prepare.ts";

export async function recreateDatabase(
  sql: Sql,
  root?: string,
  files?: readonly string[],
  options?: Readonly<{ passwords?: Passwords; baselineOnly?: boolean }>,
): Promise<void> {
  await clearDatabase(sql);
  const base = root ?? `${import.meta.dir}/../..`;
  const contents = await Promise.all(
    (files ?? schemaFiles).map(async (file) => ({
      file,
      text: await Bun.file(`${base}/${file}`).text(),
    })),
  );
  await sql.begin(async (tx) => {
    await tx.unsafe("create schema quatilo authorization quatilo_owner");
    await tx.unsafe(
      "grant usage on schema quatilo to quatilo_studio, quatilo_components",
    );
    await tx.unsafe("set local role quatilo_owner");
    await tx.unsafe(
      "create table quatilo.schema_history (position integer primary key, name text not null unique, checksum text not null)",
    );
    for (const { file, text } of contents) {
      try {
        await tx.unsafe(text);
      } catch (error) {
        throw new Error(`${file}: ${String(error)}`, { cause: error });
      }
    }
    const checksum = schemaChecksum(contents);
    await tx`insert into quatilo.schema_history values (0, 'V0', ${checksum})`;
    if (!options?.baselineOnly && files === undefined) {
      for (const [index, migration] of migrations.entries()) {
        await tx.unsafe(migration.text);
        const hash = schemaChecksum([
          { file: migration.name, text: migration.text },
        ]);
        await tx`insert into quatilo.schema_history values
          (${index + 1}, ${migration.name}, ${hash})`;
      }
    }
  });
  if (!options?.baselineOnly)
    await prepareDatabase(sql, root, files, {
      passwords: options?.passwords,
      coordinated: true,
    });
}

export async function clearDatabase(sql: Sql): Promise<void> {
  const url = process.env.DATABASE_URL ?? "";
  const owned = (process.env.QUATILO_TEST_DATABASE_URLS ?? "").split(" ");
  if (!owned.includes(url) || !url)
    throw new Error("refusing to reset an unowned test database");
  const target = new URL(url);
  if (target.hostname !== "127.0.0.1")
    throw new Error("refusing to reset a non-local test database");
  if (
    sql.options.host[0] !== target.hostname ||
    String(sql.options.port[0]) !== target.port ||
    sql.options.database !== decodeURIComponent(target.pathname.slice(1))
  )
    throw new Error("refusing to reset a different database connection");
  const native: Record<string, string> = JSON.parse(
    process.env.QUATILO_TEST_DATABASE_DIRECTORIES ?? "{}",
  );
  const directory = native[target.port];
  if (directory !== undefined) {
    await sql.begin(async (tx) => {
      const [row] = await tx<{ data: string }[]>`
        select current_setting('data_directory') as data`;
      if (row?.data !== directory)
        throw new Error("refusing to reset an unowned PostgreSQL cluster");
      await tx.unsafe("drop schema if exists quatilo cascade");
    });
    return;
  }
  const containers = spawnSync(
    "docker",
    ["ps", "--filter", "label=quatilo.test-database", "--format", "{{.Names}}"],
    { encoding: "utf8" },
  );
  if (containers.status !== 0)
    throw new Error("refusing to reset an unowned test container");
  const names = containers.stdout.trim().split("\n").filter(Boolean);
  let match = false;
  for (const name of names) {
    const port = spawnSync("docker", ["port", name, "5432/tcp"], {
      encoding: "utf8",
    });
    if (port.status === 0 && port.stdout.trim() === `127.0.0.1:${target.port}`)
      match = true;
  }
  if (!match) throw new Error("refusing to reset an unowned test container");
  await sql.unsafe("drop schema if exists quatilo cascade");
}
