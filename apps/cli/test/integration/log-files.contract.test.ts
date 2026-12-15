import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  open,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { logFilesOnDisk } from "../../src/adapters/log-files.ts";
import { logFilesContract } from "../../src/testing/log-files.contract.ts";

logFilesContract("disk", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-log-files-"));
  const path = join(root, "service.out.log");
  return {
    logs: logFilesOnDisk,
    path,
    write: (text) => writeFile(path, text),
    async read(suffix) {
      const name = `${path}${suffix}`;
      if (!(await Bun.file(name).exists())) return undefined;
      if (suffix) expect((await stat(name)).mode & 0o777).toBe(0o600);
      return readFile(name, "utf8");
    },
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
});

test("rotation keeps an open append handle and refuses a log path that is a link", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-log-append-"));
  try {
    const data = join(root, "install");
    await mkdir(data);
    const path = join(data, "service.out.log");
    const original = join(root, "keep");
    await writeFile(original, "keep me");
    await symlink(original, path);
    expect(await logFilesOnDisk.rotate(path, 3, 3)).toBe("failed");
    expect(await readFile(original, "utf8")).toBe("keep me");
    await rm(path);
    const writer = await open(path, "a");
    try {
      await writer.writeFile("first\n");
      expect(await logFilesOnDisk.rotate(path, 3, 3)).toBe("rotated");
      await writer.writeFile("second\n");
      expect(await readFile(path, "utf8")).toBe("second\n");
      expect(await readFile(`${path}.1`, "utf8")).toBe("first\n");
    } finally {
      await writer.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
