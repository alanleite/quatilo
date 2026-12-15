// Preloaded by `bun test` (bunfig.toml). When scripts/test-database.ts runs
// the suite across several workers, it starts one database per worker and
// lists their URLs in QUATILO_TEST_DATABASE_URLS; each worker then takes the
// database of its number, so files that recreate the Quatilo schema never
// share one. A DATABASE_URL a test set for itself is left alone.

/** The database URL a worker uses: its own, or `current` when it has none. */
export function workerDatabaseUrl(
  env: Record<string, string | undefined>,
): string | undefined {
  const urls = (env.QUATILO_TEST_DATABASE_URLS ?? "")
    .split(" ")
    .filter(Boolean);
  const worker = Number(env.BUN_TEST_WORKER_ID);
  if (urls.length === 0 || env.DATABASE_URL !== urls[0])
    return env.DATABASE_URL;
  if (!Number.isInteger(worker) || worker < 1) return env.DATABASE_URL;
  const url = urls[worker - 1];
  if (url === undefined)
    throw new Error(
      `Test worker ${worker} has no database: scripts/test-database.ts started ${urls.length}`,
    );
  return url;
}

const url = workerDatabaseUrl(process.env);
if (url !== undefined) process.env.DATABASE_URL = url;
