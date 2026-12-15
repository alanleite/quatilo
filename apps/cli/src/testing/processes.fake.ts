// In-memory processes: each started one runs until it is stopped or a test
// ends it; `run` answers the code a test chose for that command.
import type { Child } from "../domain/child.ts";
import type { Processes } from "../ports.ts";

export type FakeChild = Readonly<{
  command: readonly string[];
  env: Readonly<Record<string, string>>;
  end: (code: number) => void;
  running: () => boolean;
}>;

export type FakeProcesses = Readonly<{
  processes: Processes;
  started: FakeChild[];
  ran: {
    command: readonly string[];
    env: Readonly<Record<string, string>>;
    stdin: Parameters<Processes["run"]>[2];
  }[];
  busyPorts: Set<number>;
  /** The exit code `run` answers for a command whose second word contains the key. */
  codes: Map<string, number>;
  captured: (readonly string[])[];
  /** What `capture` answers for a command whose words, joined by spaces, contain the key. */
  captures: Map<string, Readonly<{ code: number; error: string }>>;
  /** Like `codes`, answered from the text given as standard input, before `codes`. */
  inputCodes: Map<string, (text: string | null) => number>;
}>;

export function createFakeProcesses(): FakeProcesses {
  const started: FakeChild[] = [];
  const ran: FakeProcesses["ran"] = [];
  const busyPorts = new Set<number>();
  const codes = new Map<string, number>();
  const captured: (readonly string[])[] = [];
  const captures: FakeProcesses["captures"] = new Map();
  const inputCodes: FakeProcesses["inputCodes"] = new Map();
  return {
    started,
    ran,
    busyPorts,
    codes,
    captured,
    captures,
    inputCodes,
    processes: {
      async capture(command) {
        captured.push(command);
        for (const [key, result] of captures)
          if (command.join(" ").includes(key)) return result;
        return { code: 0, error: "" };
      },
      start(command, env): Child {
        let end!: (code: number) => void;
        let running = true;
        const exited = new Promise<number>((resolve) => {
          end = (code) => {
            running = false;
            resolve(code);
          };
        });
        started.push({ command, env, end, running: () => running });
        return {
          exited,
          async stop() {
            if (running) end(0);
            return exited;
          },
        };
      },
      async run(command, env, stdin) {
        ran.push({ command, env, stdin });
        for (const [key, answer] of inputCodes)
          if ((command[1] ?? "").includes(key))
            return answer(typeof stdin === "object" ? stdin.text : null);
        for (const [key, code] of codes)
          if ((command[1] ?? "").includes(key)) return code;
        return 0;
      },
      portFree: async (port, _host) => !busyPorts.has(port),
    },
  };
}
