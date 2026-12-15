const services = {
  studio: () => import("../apps/studio/src/main.ts"),
  "studio-web": () => import("../apps/studio-web/src/main.ts"),
  orchestrator: () => import("../apps/orchestrator/src/main.ts"),
  runner: () => import("../apps/runner/src/main.ts"),
  dashboard: () => import("../apps/dashboard/src/main.ts"),
};

export async function main(
  argv: readonly string[],
): Promise<number | undefined> {
  const [command, program, ...args] = argv;
  if (command === "db" && program === "prepare")
    return (await import("./db-prepare.ts")).main(args);
  if (command === "plugin-worker")
    return (await services.orchestrator()).main(argv);
  if (command === "serve" || command === "component") {
    if (!program || !Object.hasOwn(services, program)) {
      console.error(
        "usage: quatilo serve studio|studio-web|orchestrator|runner|dashboard",
      );
      return 2;
    }
    if (
      command === "serve" &&
      program === "dashboard" &&
      process.env.DASHBOARD_DATA
    ) {
      const { installedDashboardUrl } = await import(
        "../apps/cli/src/adapters/installation-database.ts"
      );
      const url = await installedDashboardUrl(
        process.env.DASHBOARD_DATA,
        process.env.DATABASE_URL,
      );
      return (await services.dashboard()).main(["serve", ...args], url);
    }
    const service = await services[program as keyof typeof services]();
    return service.main(command === "serve" ? ["serve", ...args] : args);
  }
  return (await import("../apps/cli/src/main.ts")).main(argv);
}

if (import.meta.main) {
  try {
    const code = await main(process.argv.slice(2));
    if (code !== undefined) process.exit(code);
  } catch (error) {
    console.error(
      `quatilo stopped on a defect: ${Error.isError(error) ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}
