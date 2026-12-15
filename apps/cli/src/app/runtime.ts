export function program(
  root: string,
  name: "studio" | "runner" | "orchestrator" | "studio-web" | "db-prepare",
  bundled: boolean,
): string[] {
  const path = (suffix: string) => `${root}/${suffix}`.replace(/\/+/g, "/");
  if (bundled) return [path(name)];
  return [
    "bun",
    name === "db-prepare"
      ? path("scripts/db-prepare.ts")
      : path(`apps/${name}/src/main.ts`),
  ];
}
