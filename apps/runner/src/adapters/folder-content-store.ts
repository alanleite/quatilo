// The content store as a local folder, one file per hash at
// `<store>/sha256/<64 hexadecimal characters>`, the layout Studio reads too
// (contracts/cli.md, Content store layout). A write goes to
// `<store>/sha256/.tmp-<id>` and is renamed onto its name, so a name never
// holds partial content; reading checks the content against its hash
// (FR-034).
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { isContentHash } from "../domain/observed.ts";
import type { ContentStore } from "../ports.ts";

const sha256 = (bytes: Uint8Array): string =>
  `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;

const code = (error: unknown): string | undefined =>
  (error as { code?: string } | null)?.code;

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : String(error);
};

export function createFolderContentStore(
  folder: string,
  options: Readonly<{
    /** Called after the content is written and before the rename; a test throws here to interrupt a write. */
    beforeRename?: (tempPath: string) => Promise<void> | void;
  }> = {},
): ContentStore {
  const hashes = join(folder, "sha256");
  const pathOf = (hash: string) => join(hashes, hash.slice("sha256:".length));

  const read: ContentStore["read"] = async (hash) => {
    if (!isContentHash(hash)) return { kind: "missing" };
    try {
      const bytes = new Uint8Array(await readFile(pathOf(hash)));
      return sha256(bytes) === hash
        ? { kind: "found", bytes }
        : { kind: "mismatch" };
    } catch (error) {
      if (code(error) === "ENOENT") return { kind: "missing" };
      return { kind: "failed", reason: reasonOf(error) };
    }
  };

  return {
    read,

    async write(bytes) {
      const hash = sha256(bytes);
      const target = pathOf(hash);
      const temp = join(hashes, `.tmp-${randomUUID()}`);
      try {
        await mkdir(hashes, { recursive: true });
        const existing = await stat(target).catch(() => null);
        if (existing?.isFile() && existing.size === bytes.byteLength) {
          const found = await read(hash);
          if (found.kind === "found") return { kind: "written", hash };
        }
        const file = await open(temp, "wx", 0o644);
        try {
          await file.writeFile(bytes);
          await file.sync();
        } finally {
          await file.close();
        }
        await options.beforeRename?.(temp);
        await rename(temp, target);
        return { kind: "written", hash };
      } catch (error) {
        await rm(temp, { force: true }).catch(() => undefined);
        return { kind: "failed", reason: reasonOf(error) };
      }
    },
  };
}
