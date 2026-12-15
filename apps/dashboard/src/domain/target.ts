/** `host:port/database` of a database URL, never its user or password. */
export function databaseTarget(url: string): string {
  try {
    const parsed = new URL(url);
    const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
    return `${parsed.hostname}:${parsed.port || "5432"}/${database}`;
  } catch {
    return "an invalid database URL";
  }
}

const entities: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** The page with the database it follows in its title and heading. */
export const titledPage = (html: string, target: string): string =>
  html.replaceAll(
    "{{target}}",
    target.replace(/[&<>"']/g, (c) => entities[c] ?? c),
  );
