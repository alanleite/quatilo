import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import postgres, { type Sql } from "postgres";
import { artifactListMigration } from "../apps/studio/src/adapters/artifact-list-migration.ts";
import { databaseUrl, describeTarget } from "./database.ts";
import { migrationFiles, schemaFiles } from "./schema-files.ts";

export { migrationFiles, schemaFiles } from "./schema-files.ts";

declare const QUATILO_BUNDLED: boolean | undefined;
const repositoryRoot =
  typeof QUATILO_BUNDLED !== "undefined" && QUATILO_BUNDLED
    ? dirname(process.execPath)
    : join(import.meta.dir, "..");

export const baselineChecksum =
  "sha256:30cd339cebe00153d687ad30c5c4510cc323809d86fda737a0534991000a7cfd";

export const databaseUsers = {
  owner: "quatilo_owner",
  studio: "quatilo_studio",
  components: "quatilo_components",
  dashboard: "quatilo_dashboard",
} as const;

/**
 * The passwords of the users that log in. The dashboard's has no default:
 * without one its user is created unable to log in, so an upgrade run by a
 * CLI that does not know it never leaves a user with a known password.
 */
export type Passwords = Readonly<{
  studio: string;
  components: string;
  dashboard?: string;
}>;
export const passwordsFrom = (
  env: Record<string, string | undefined> = process.env,
): Passwords => ({
  studio: env.QUATILO_STUDIO_PASSWORD || databaseUsers.studio,
  components: env.QUATILO_COMPONENTS_PASSWORD || databaseUsers.components,
  ...(env.QUATILO_DASHBOARD_PASSWORD
    ? { dashboard: env.QUATILO_DASHBOARD_PASSWORD }
    : {}),
});

/**
 * Creates the dashboard's user when it is missing: it logs in only with a
 * password and every session it opens is read only; the migration
 * `dashboard-001-reader` grants it SELECT on every table and nothing else.
 */
async function ensureDashboardUser(
  tx: postgres.TransactionSql,
  password: string | undefined,
): Promise<void> {
  const [found] = await tx<{ rolcanlogin: boolean }[]>`
    select rolcanlogin from pg_roles where rolname = ${databaseUsers.dashboard}`;
  if (found && (found.rolcanlogin || !password)) return;
  await tx`select set_config('quatilo.dashboard_password', ${password ?? ""}, true)`;
  await tx.unsafe(
    "do $$ begin if not exists (select from pg_roles where rolname = 'quatilo_dashboard') then create role quatilo_dashboard nologin; end if; if current_setting('quatilo.dashboard_password') <> '' then execute format('alter role quatilo_dashboard login password %L', current_setting('quatilo.dashboard_password')); end if; end $$",
  );
  await tx.unsafe(
    "alter role quatilo_dashboard set default_transaction_read_only = on",
  );
}

export function schemaChecksum(
  contents: readonly { file: string; text: string }[],
): string {
  const hasher = new Bun.CryptoHasher("sha256");
  for (const { file, text } of contents) hasher.update(`${file}\0${text}\0`);
  return `sha256:${hasher.digest("hex")}`;
}

export function checkSchemaFiles(
  root: string = repositoryRoot,
  files: readonly string[] = schemaFiles,
): string[] {
  const disk = [
    ...new Bun.Glob("{apps,packages}/*/{sql,migrations}/**/*.sql").scanSync({
      cwd: root,
    }),
  ].sort();
  const listed = files === schemaFiles ? [...files, ...migrationFiles] : files;
  return [
    ...disk
      .filter((f) => !listed.includes(f))
      .map((f) => `${f} is not listed in schemaFiles`),
    ...listed
      .filter((f) => !existsSync(join(root, f)))
      .map((f) => `${f} is listed in schemaFiles but does not exist`),
  ];
}

type Migration = Readonly<{ name: string; text: string }>;
export const migrations: readonly Migration[] = [
  {
    name: "001-artifact-archive",
    text: readFileSync(
      join(repositoryRoot, migrationFiles[0] as string),
      "utf8",
    ),
  },
  artifactListMigration,
  {
    name: "003-launch-facts",
    text: readFileSync(join(repositoryRoot, migrationFiles[5]), "utf8"),
  },
  {
    name: "content-store-001-studio-write",
    text: readFileSync(
      join(repositoryRoot, migrationFiles[2] as string),
      "utf8",
    ),
  },
  {
    name: "002-artifact-library",
    text: readFileSync(
      join(repositoryRoot, migrationFiles[1] as string),
      "utf8",
    ),
  },
  {
    name: "003-round-library",
    text: readFileSync(
      join(repositoryRoot, migrationFiles[3] as string),
      "utf8",
    ),
  },
  {
    name: "004-studio-comment-anchors",
    text: readFileSync(
      join(repositoryRoot, migrationFiles[4] as string),
      "utf8",
    ),
  },
  {
    name: "004-managed-launches",
    text: readFileSync(join(repositoryRoot, migrationFiles[6]), "utf8"),
  },
  {
    name: "fact-log-001-launch-decision",
    text: readFileSync(join(repositoryRoot, migrationFiles[7]), "utf8"),
  },
  {
    name: "dashboard-001-reader",
    text: readFileSync(join(repositoryRoot, migrationFiles[8]), "utf8"),
  },
  {
    name: "005-studio-artifact-tags",
    text: readFileSync(join(repositoryRoot, migrationFiles[9]), "utf8"),
  },
  {
    name: "006-studio-reopen-step",
    text: readFileSync(join(repositoryRoot, migrationFiles[10]), "utf8"),
  },
  {
    name: "005-orchestrator-followed-pull-requests",
    text: readFileSync(join(repositoryRoot, migrationFiles[11]), "utf8"),
  },
];

export async function prepareDatabase(
  sql: Sql,
  root = repositoryRoot,
  files: readonly string[] = schemaFiles,
  options: Readonly<{
    passwords?: Passwords;
    migrations?: readonly Migration[];
    coordinated?: boolean;
    existing?: boolean;
  }> = {},
): Promise<"initialized" | "current" | "migrated"> {
  const contents = await Promise.all(
    files.map(async (file) => ({
      file,
      text: await Bun.file(join(root, file)).text(),
    })),
  );
  const baseline = schemaChecksum(contents);
  if (files === schemaFiles && baseline !== baselineChecksum)
    throw new Error("V0 SQL changed; add an ordered migration instead");
  const pending = options.migrations ?? migrations;
  if (new Set(pending.map((m) => m.name)).size !== pending.length)
    throw new Error("duplicate migration names");
  const expected = [
    { name: "V0", checksum: baseline },
    ...pending.map((m) => ({
      name: m.name,
      checksum: schemaChecksum([{ file: m.name, text: m.text }]),
    })),
  ];
  return await sql.begin(async (tx) => {
    await tx.unsafe("set local lock_timeout = '10s'");
    await tx`select pg_advisory_xact_lock(hashtext('quatilo.schema.prepare'))`;
    const [state] = await tx<
      { schema: boolean; objects: boolean; roles: boolean }[]
    >`
      select
        exists(select 1 from pg_namespace where nspname = 'quatilo') as schema,
        exists(select 1 from pg_namespace where nspname not in ('public', 'information_schema')
          and nspname not like 'pg_%')
        or exists(select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public')
        or exists(select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public')
        or exists(select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
          where n.nspname = 'public')
        or exists(select 1 from pg_extension where extname <> 'plpgsql') as objects,
        exists(select 1 from pg_roles where rolname in ('quatilo_owner', 'quatilo_studio', 'quatilo_components', 'quatilo_dashboard')) as roles`;
    if (!state) throw new Error("cannot determine database state");
    if (!state.schema) {
      if (options.existing)
        throw new Error(
          "installation database has no V0 history; no changes made",
        );
      if (state.objects || state.roles)
        throw new Error(
          "unknown database state or existing Quatilo roles; use a new PostgreSQL cluster; no changes made",
        );
      if (pending.length && !options.coordinated)
        throw new Error(
          "pending migrations require safe coordination; no changes made",
        );
      const passwords = options.passwords ?? passwordsFrom();
      await tx.unsafe(`create role quatilo_owner nologin`);
      await tx`select set_config('quatilo.studio_password', ${passwords.studio}, true)`;
      await tx`select set_config('quatilo.components_password', ${passwords.components}, true)`;
      await tx.unsafe(
        "do $$ begin execute format('create role quatilo_studio login password %L', current_setting('quatilo.studio_password')); execute format('create role quatilo_components login password %L', current_setting('quatilo.components_password')); end $$",
      );
      await ensureDashboardUser(tx, passwords.dashboard);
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
      await tx`insert into quatilo.schema_history values (0, ${expected[0]?.name ?? ""}, ${baseline})`;
      for (let i = 0; i < pending.length; i++) {
        const migration = pending[i];
        const record = expected[i + 1];
        if (!migration || !record) throw new Error("missing migration");
        await tx.unsafe(migration.text);
        await tx`insert into quatilo.schema_history values (${i + 1}, ${record.name}, ${record.checksum})`;
      }
      return "initialized" as const;
    }
    const [historyTable] = await tx<{ present: boolean }[]>`
      select to_regclass('quatilo.schema_history') is not null as present`;
    if (!historyTable?.present)
      throw new Error(
        "unknown database state: missing V0 history; use a new PostgreSQL cluster; no changes made",
      );
    const history = await tx<
      { position: number; name: string; checksum: string }[]
    >`
      select position, name, checksum from quatilo.schema_history order by position`;
    if (
      history.length === 0 ||
      history.length > expected.length ||
      history.some(
        (row, i) =>
          row.position !== i ||
          row.name !== expected[i]?.name ||
          row.checksum !== expected[i]?.checksum,
      )
    )
      throw new Error("unknown or changed database history; no changes made");
    const dashboard = (options.passwords ?? passwordsFrom()).dashboard;
    if (history.length === expected.length) {
      if (
        options.coordinated &&
        dashboard &&
        history.some(({ name }) => name === "dashboard-001-reader")
      )
        await ensureDashboardUser(tx, dashboard);
      return "current" as const;
    }
    if (!options.coordinated)
      throw new Error(
        "pending migrations require safe coordination; no changes made",
      );
    await ensureDashboardUser(tx, dashboard);
    await tx.unsafe("set local role quatilo_owner");
    for (let i = history.length; i < expected.length; i++) {
      const migration = pending[i - 1];
      const record = expected[i];
      if (!migration || !record) throw new Error("missing migration");
      await tx.unsafe(migration.text);
      await tx`insert into quatilo.schema_history values (${i}, ${record.name}, ${record.checksum})`;
    }
    return "migrated" as const;
  });
}

export async function main(args: readonly string[]): Promise<number> {
  let sql: Sql | undefined;
  try {
    const problems = checkSchemaFiles();
    if (problems.length) throw new Error(problems.join("; "));
    const url = databaseUrl();
    sql = postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} });
    if (
      args.some((arg) => !["--coordinated", "--existing"].includes(arg)) ||
      new Set(args).size !== args.length
    )
      throw new Error("usage: db-prepare [--coordinated] [--existing]");
    const coordinated = args.includes("--coordinated");
    const existing = args.includes("--existing");
    if (coordinated && existing)
      await (
        await import("../apps/cli/src/main.ts")
      ).adoptInstallationPasswordFile(repositoryRoot, url);
    const passwords = passwordsFrom();
    const dashboard =
      passwords.dashboard ??
      (coordinated && existing
        ? await (
            await import("../apps/cli/src/adapters/installation-database.ts")
          ).dashboardPasswordForUpgrade(repositoryRoot, url)
        : undefined);
    const result = await prepareDatabase(sql, undefined, undefined, {
      coordinated,
      existing,
      passwords: { ...passwords, dashboard },
    });
    console.log(`Database at ${describeTarget(url)}: ${result}`);
    return 0;
  } catch (error) {
    console.error(
      `Cannot prepare the database: ${Error.isError(error) ? error.message : String(error)}`,
    );
    return 1;
  } finally {
    await sql?.end({ timeout: 0 });
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
