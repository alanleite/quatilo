import type { InstalledVersion } from "../domain/release";
import type { Installation } from "../ports";

export function createFakeInstallation(
  initial: InstalledVersion,
  options: Readonly<{
    problems?: readonly string[];
    stopRunner?: "stopped" | "unsupported" | "timeout" | "failed";
    runnerOutcomes?: readonly (
      | "stopped"
      | "unsupported"
      | "timeout"
      | "failed"
    )[];
    health?: readonly boolean[];
    migration?: Awaited<ReturnType<Installation["migrate"]>>;
    databaseMatches?: boolean;
    fail?: "stopServices" | "select" | "start";
  }> = {},
) {
  const calls: string[] = [];
  const health = [...(options.health ?? [true])];
  const runnerOutcomes = [...(options.runnerOutcomes ?? [])];
  let selected = initial.path;
  let runnerStopped = false;
  let servicesStopped = false;
  const installation: Installation = {
    async current() {
      calls.push("current");
      return initial;
    },
    async validate(candidate) {
      calls.push(`validate:${candidate}`);
      return options.problems ?? [];
    },
    async stopRunner(input) {
      calls.push(
        `runner:${input.rollback ? "rollback" : "upgrade"}:${input.force ? "force" : "drain"}`,
      );
      const result = runnerOutcomes.shift() ?? options.stopRunner ?? "stopped";
      if (result === "stopped") runnerStopped = true;
      return result;
    },
    async stopServices() {
      calls.push("stop");
      if (!runnerStopped || options.fail === "stopServices") return false;
      servicesStopped = true;
      return true;
    },
    async migrate() {
      return options.migration ?? "ready";
    },
    async databaseMatches() {
      return options.databaseMatches ?? true;
    },
    async select(path) {
      calls.push(`select:${path}`);
      if (!servicesStopped || options.fail === "select") return false;
      selected = path;
      return true;
    },
    async start() {
      calls.push("start");
      if (!servicesStopped || options.fail === "start") return false;
      runnerStopped = false;
      servicesStopped = false;
      return true;
    },
    async healthy() {
      calls.push("health");
      return health.shift() ?? false;
    },
  };
  return { installation, calls, selected: () => selected };
}
