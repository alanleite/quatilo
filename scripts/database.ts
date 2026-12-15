// Connection helpers shared by the recreate command and the integration tests.

export const missingDatabaseUrl =
  "DATABASE_URL is not set; copy .env.example to .env or export it";

/** The database URL from the environment; throws when it is missing or empty. */
export function databaseUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  const url = env.DATABASE_URL;
  if (!url) throw new Error(missingDatabaseUrl);
  return url;
}

/** `host:port/database` of a database URL, never with its user or password. */
export function describeTarget(url: string): string {
  try {
    const parsed = new URL(url);
    const port = parsed.port || "5432";
    const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
    return `${parsed.hostname}:${port}/${database}`;
  } catch {
    return "an invalid DATABASE_URL";
  }
}
