// The contract every Processes passes.
import { describe, expect, test } from "bun:test";
import type { Processes } from "../ports.ts";

export type ProcessesHarness = Readonly<{
  processes: Processes;
  /** A command that runs until stopped. */
  long: readonly string[];
  /** A command that exits with code 3. */
  three: readonly string[];
  /** A command that exits 4 when its standard input is exactly "first line\n", otherwise 5. */
  readsInput: readonly string[];
  /** Holds a port busy until the returned function frees it. */
  hold: () => Promise<{ port: number; free: () => void }>;
  /** A command that writes "trouble" to standard error and exits with code 3. */
  complain: readonly string[];
  /** A command that cannot be started. */
  missing: readonly string[];
}>;

export function processesContract(
  name: string,
  setup: () => Promise<ProcessesHarness>,
) {
  describe(`Processes contract: ${name}`, () => {
    test("a started process runs until stopped; a run answers its exit code", async () => {
      const h = await setup();
      const child = h.processes.start(h.long, {});
      let ended = false;
      child.exited.then(() => {
        ended = true;
      });
      await Bun.sleep(200);
      expect(ended).toBe(false);
      await child.stop();
      expect(ended).toBe(true);
      expect(await h.processes.run(h.three, {}, "none")).toBe(3);
    });

    test("a captured run answers its exit code and standard error", async () => {
      const h = await setup();
      const result = await h.processes.capture(h.complain, {});
      expect(result.code).toBe(3);
      expect(result.error).toContain("trouble");
      expect((await h.processes.capture(h.missing, {})).code).not.toBe(0);
    });

    test("a run can be given its standard input as text", async () => {
      const h = await setup();
      expect(
        await h.processes.run(h.readsInput, {}, { text: "first line\n" }),
      ).toBe(4);
      expect(await h.processes.run(h.readsInput, {}, { text: "other\n" })).toBe(
        5,
      );
      expect(await h.processes.run(h.readsInput, {}, "none")).toBe(5);
    });

    test("a port in use is not free; a released one is", async () => {
      const h = await setup();
      const held = await h.hold();
      expect(await h.processes.portFree(held.port)).toBe(false);
      expect(await h.processes.portFree(held.port, "127.0.0.1")).toBe(false);
      held.free();
      expect(await h.processes.portFree(held.port)).toBe(true);
    });
  });
}
