// Lock files on the machine through the same contract suite as the fake. Each
// process of the suite is a real process, killed with SIGKILL, so its lock is
// freed only by the operating system.
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { NameLocks } from "../../src/ports.ts";
import { nameLocksSuite } from "../../src/testing/name-locks.contract.ts";
import { integrationFile } from "./setup.ts";

const file = integrationFile("name-locks", { credentials: false });
const holderScript = resolve(import.meta.dir, "name-lock-holder.ts");
const holders: ReturnType<typeof Bun.spawn>[] = [];
const made: string[] = [];
let counter = 0;

afterEach(async () => {
  for (const holder of holders.splice(0)) {
    holder.kill("SIGKILL");
    await holder.exited;
  }
  for (const path of made.splice(0))
    rmSync(path, { recursive: true, force: true });
});

/** A process that holds each name it is asked for, one process per call. */
const processIn = (folder: string) => {
  const ended: (() => Promise<void>)[] = [];
  const locks: NameLocks = {
    hold: async (name) => {
      const holder = Bun.spawn(["bun", holderScript, folder, name], {
        stdout: "pipe",
        stderr: "inherit",
      });
      holders.push(holder);
      ended.push(async () => {
        holder.kill("SIGKILL");
        await holder.exited;
      });
      const reader = holder.stdout.getReader();
      const { value } = await reader.read();
      reader.releaseLock();
      return new TextDecoder().decode(value).trim() as
        | "held"
        | "taken"
        | "failed";
    },
  };
  return { locks, ended };
};

nameLocksSuite("files", async () => {
  counter += 1;
  const folder = join(file.folder(), `case-${counter}`);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  made.push(folder);
  return {
    process: async () => {
      // One OS process per hold; a process that holds a name answers "held"
      // again only through the same OS process, so a repeated hold reuses it.
      const held = new Map<string, "held" | "taken" | "failed">();
      const { locks, ended } = processIn(folder);
      return {
        locks: {
          hold: async (name) => {
            const known = held.get(name);
            if (known === "held") return "held";
            const answer = await locks.hold(name);
            held.set(name, answer);
            return answer;
          },
        },
        kill: async () => {
          for (const end of ended.splice(0)) await end();
        },
      };
    },
    name: () => {
      counter += 1;
      return `t-${process.pid}-${counter}`;
    },
    breakLock: async (name) => {
      const target = join(folder, `${name}-target`);
      writeFileSync(target, "");
      symlinkSync(target, join(folder, `quatilo-runner-${name}.lock`));
    },
  };
});

test("files: the process that holds a name holds it again, and a lock owned by nobody else is created", async () => {
  const { createFileNameLocks } = await import(
    "../../src/adapters/file-name-locks.ts"
  );
  counter += 1;
  const folder = join(file.folder(), `case-${counter}`);
  mkdirSync(folder, { recursive: true });
  made.push(folder);
  const locks = createFileNameLocks({ folder });
  const name = `t-${process.pid}-${counter}`;
  expect(await locks.hold(name)).toBe("held");
  expect(await createFileNameLocks({ folder }).hold(name)).toBe("held");
});
