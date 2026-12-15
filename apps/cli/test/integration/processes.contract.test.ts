// Real child processes and a real port.
import { processes } from "../../src/adapters/processes.ts";
import { processesContract } from "../../src/testing/processes.contract.ts";

processesContract("real", async () => ({
  processes,
  long: ["bun", "-e", "setInterval(() => {}, 1000)"],
  three: ["bun", "-e", "process.exit(3)"],
  complain: [
    "bun",
    "-e",
    'process.stderr.write("trouble\\n"); process.exit(3)',
  ],
  missing: ["quatilo-no-such-command"],
  readsInput: [
    "bun",
    "-e",
    "process.exit((await Bun.stdin.text()) === 'first line\\n' ? 4 : 5)",
  ],
  hold: async () => {
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () => new Response(),
    });
    return { port: server.port as number, free: () => server.stop(true) };
  },
}));
