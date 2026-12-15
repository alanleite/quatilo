import { constants } from "node:fs";
import { mkdtemp, open, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { LogFiles } from "../ports.ts";
import { syncDirectory } from "./private-root.ts";

const missing = (error: unknown) =>
  (error as NodeJS.ErrnoException).code === "ENOENT";

export const logFilesOnDisk: LogFiles = {
  async rotate(path, limit, keep) {
    let source: Awaited<ReturnType<typeof open>>;
    try {
      source = await open(
        path,
        constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
    } catch (error) {
      return missing(error) ? "missing" : "failed";
    }
    try {
      const info = await source.stat();
      if (!info.isFile() || info.nlink !== 1 || info.uid !== process.getuid?.())
        return "failed";
      if (info.size <= limit) return "kept";
      const temporary = await mkdtemp(join(dirname(path), ".log-rotation-"));
      try {
        const copy = join(temporary, "copy");
        const target = await open(copy, "wx", 0o600);
        try {
          const chunk = Buffer.alloc(64 * 1024);
          for (let offset = 0; offset < info.size; ) {
            const { bytesRead } = await source.read(
              chunk,
              0,
              Math.min(chunk.length, info.size - offset),
              offset,
            );
            if (!bytesRead) return "failed";
            await target.writeFile(chunk.subarray(0, bytesRead));
            offset += bytesRead;
          }
          await target.sync();
        } finally {
          await target.close();
        }
        for (let generation = keep; generation > 1; generation--)
          await rename(
            `${path}.${generation - 1}`,
            `${path}.${generation}`,
          ).catch((error) => {
            if (!missing(error)) throw error;
          });
        await rename(copy, `${path}.1`);
        await syncDirectory(dirname(path));
        await source.truncate(0);
        return "rotated";
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    } catch {
      return "failed";
    } finally {
      await source.close();
    }
  },
};
