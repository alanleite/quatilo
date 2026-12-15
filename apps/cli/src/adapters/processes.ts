// Child processes with their output passed through, and a check that a port
// is free on 127.0.0.1.
import { createServer } from "node:net";
import type { Processes } from "../ports.ts";

export const processes: Processes = {
  start(command, env) {
    const child = Bun.spawn([...command], {
      env: { ...process.env, ...env },
      stdout: "inherit",
      stderr: "inherit",
    });
    return {
      exited: child.exited,
      async stop() {
        child.kill("SIGTERM");
        return child.exited;
      },
    };
  },
  async run(command, env, stdin) {
    const child = Bun.spawn([...command], {
      env: { ...process.env, ...env },
      stdin:
        stdin === "inherit"
          ? "inherit"
          : stdin === "none"
            ? "ignore"
            : new TextEncoder().encode(stdin.text),
      stdout: "inherit",
      stderr: "inherit",
    });
    return child.exited;
  },
  async capture(command, env) {
    let child: ReturnType<typeof Bun.spawn>;
    try {
      child = Bun.spawn([...command], {
        env: { ...process.env, ...env },
        stdin: "ignore",
        stdout: "ignore",
        stderr: "pipe",
        signal: AbortSignal.timeout(120_000),
      });
    } catch {
      return { code: 127, error: `${command[0]} cannot be started` };
    }
    const limit = 64 * 1024;
    const kept: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of child.stderr as ReadableStream<Uint8Array>) {
      if (size < limit) kept.push(chunk.subarray(0, limit - size));
      size += chunk.length;
    }
    return {
      code: await child.exited,
      error: new TextDecoder().decode(Buffer.concat(kept)),
    };
  },
  portFree: (port, host = "127.0.0.1") =>
    new Promise((resolve) => {
      const server = createServer();
      server.once("error", () => resolve(false));
      server.listen(port, host, () => server.close(() => resolve(true)));
    }),
};
