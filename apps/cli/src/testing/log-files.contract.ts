import { expect, test } from "bun:test";
import type { LogFiles } from "../ports.ts";

export function logFilesContract(
  label: string,
  setup: () => Promise<{
    logs: LogFiles;
    path: string;
    write: (text: string) => Promise<void>;
    read: (suffix: string) => Promise<string | undefined>;
    cleanup: () => Promise<void>;
  }>,
) {
  test(`log files: ${label} keeps the live file and only three rotated copies`, async () => {
    const { logs, path, write, read, cleanup } = await setup();
    try {
      expect(await logs.rotate(path, 3, 3)).toBe("missing");
      await write("one");
      expect(await logs.rotate(path, 3, 3)).toBe("kept");
      for (const text of ["one\n", "two\n", "three\n", "four\n"]) {
        await write(text);
        expect(await logs.rotate(path, 3, 3)).toBe("rotated");
        expect(await read("")).toBe("");
        expect(await read(".1")).toBe(text);
      }
      expect(await read(".2")).toBe("three\n");
      expect(await read(".3")).toBe("two\n");
      expect(await read(".4")).toBeUndefined();
    } finally {
      await cleanup();
    }
  });
}
