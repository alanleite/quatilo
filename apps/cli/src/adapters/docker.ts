// Docker through its command line.
import { postgresRunArguments, postgresSetupOf } from "../domain/state.ts";
import type { Docker } from "../ports.ts";

/**
 * Docker through `command`, the `docker` on the PATH by default. Lifecycle
 * queries and removals stop after `timeout` milliseconds and count as Docker
 * not answering.
 */
export function createDocker(command = "docker", timeout = 30_000): Docker {
  const run = async (args: readonly string[], limited = false) => {
    const child = Bun.spawn([command, ...args], {
      stdout: "pipe",
      stderr: "pipe",
      ...(limited ? { signal: AbortSignal.timeout(timeout) } : {}),
    });
    const [code, stdout] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    return { code, stdout };
  };
  return {
    answers: async () =>
      (await run(["info", "--format", "{{.ServerVersion}}"])).code === 0,
    async version() {
      if (!Bun.which(command)) return { kind: "missing" };
      const result = await run(["version", "--format", "{{.Server.Version}}"]);
      const server = result.stdout.trim();
      return result.code === 0 && server
        ? { kind: "answers", server }
        : { kind: "silent" };
    },
    async pull(image) {
      if (!Bun.which(command)) return false;
      return (await run(["pull", "--quiet", image])).code === 0;
    },
    imagePresent: async (image) =>
      (await run(["image", "inspect", image])).code === 0,
    containerExists: async (name) =>
      (await run(["container", "inspect", name])).code === 0,
    async containerState(name) {
      if (!/^[A-Za-z0-9_-]+$/.test(name)) return "unknown";
      try {
        const result = await run(
          [
            "container",
            "ls",
            "--all",
            "--filter",
            `name=^/${name}$`,
            "--format",
            "{{.State}}",
          ],
          true,
        );
        if (result.code !== 0) return "unknown";
        const state = result.stdout.trim();
        switch (state) {
          case "":
            return "missing";
          case "running":
          case "exited":
          case "created":
          case "paused":
          case "restarting":
          case "removing":
          case "dead":
            return state;
          default:
            return "unknown";
        }
      } catch {
        return "unknown";
      }
    },
    async startPostgres(input) {
      const args = postgresRunArguments(input);
      return args !== null && (await run(args)).code === 0;
    },
    async postgresSetup(name) {
      try {
        const result = await run(["container", "inspect", name], true);
        return result.code === 0
          ? postgresSetupOf(JSON.parse(result.stdout))
          : null;
      } catch {
        return null;
      }
    },
    stop: async (name) =>
      (await run(["stop", name], true).catch(() => ({ code: 1 }))).code === 0,
    start: async (name) =>
      (await run(["start", name], true).catch(() => ({ code: 1 }))).code === 0,
    rename: async (from, to) =>
      (await run(["rename", from, to], true).catch(() => ({ code: 1 })))
        .code === 0,
    async waitReady(name, ms) {
      const until = Date.now() + ms;
      while (Date.now() < until) {
        const ready = await run([
          "exec",
          name,
          "pg_isready",
          "--username",
          "quatilo",
          "--dbname",
          "quatilo",
          "--host",
          "127.0.0.1",
        ]);
        if (ready.code === 0) return true;
        await Bun.sleep(500);
      }
      return false;
    },
    async remove(name) {
      await run(["stop", name], true).catch(() => undefined);
      await run(["rm", "--force", name], true).catch(() => undefined);
    },
  };
}

export const docker = createDocker();
