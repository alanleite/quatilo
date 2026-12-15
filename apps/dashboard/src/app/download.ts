import { isContentHash } from "../domain/content.ts";
import {
  type Download,
  maskedBytes,
  safeName,
  safePath,
  uniqueNames,
  zipOf,
} from "../domain/download.ts";
import {
  downloadLimit,
  failed,
  ok,
  type Problem,
  type Read,
  zipFileLimit,
} from "../domain/rows.ts";
import type { DevDatabase } from "../ports.ts";

const refused = (message: string): Problem => ({
  kind: "error",
  code: null,
  message,
});

const notHash = refused(
  "not a content hash: sha256: and 64 hexadecimal characters",
);

type Whole =
  | Readonly<{ kind: "found"; bytes: Uint8Array }>
  | Readonly<{ kind: "problem"; problem: Problem }>;

/** A whole content, or why not: unknown hash, too large or unreadable. */
async function whole(db: DevDatabase, hash: string): Promise<Whole> {
  const read = await db.content(hash, downloadLimit + 1);
  if (!read.ok) return { kind: "problem", problem: read.problem };
  if (read.data === null)
    return { kind: "problem", problem: refused(`no content ${hash}`) };
  if (read.data.size > downloadLimit)
    return {
      kind: "problem",
      problem: refused(`${hash} is larger than ${downloadLimit} bytes`),
    };
  return { kind: "found", bytes: read.data.head };
}

/** One content to download under `name`, masked when it is text. */
export const downloadContent =
  (ports: Readonly<{ db: DevDatabase }>) =>
  async (hash: string, name: string | null): Promise<Read<Download>> => {
    if (!isContentHash(hash)) return failed(notHash);
    const found = await whole(ports.db, hash);
    if (found.kind === "problem") return failed(found.problem);
    const masked = maskedBytes(found.bytes);
    return ok({
      filename: safeName(name, `${hash.slice(7, 19)}.bin`),
      contentType: masked.text
        ? "text/plain; charset=utf-8"
        : "application/octet-stream",
      parts: [masked.bytes],
    });
  };

export type ZipEntry = Readonly<{ hash: string; path: string }>;

/** `hash:path` pairs as zip entries; null when one is malformed. */
export function zipEntriesOf(
  values: readonly string[],
): readonly ZipEntry[] | null {
  const entries = values.map((value) => {
    const at = value.indexOf(":", "sha256:".length);
    return at < 0
      ? null
      : { hash: value.slice(0, at), path: value.slice(at + 1) };
  });
  return entries.every(
    (entry): entry is ZipEntry => entry !== null && isContentHash(entry.hash),
  )
    ? entries
    : null;
}

/** Several contents in one zip under `name`, each masked when it is text. */
export const downloadZip =
  (ports: Readonly<{ db: DevDatabase }>) =>
  async (
    entries: readonly ZipEntry[] | null,
    name: string | null,
  ): Promise<Read<Download>> => {
    if (entries === null) return failed(notHash);
    if (entries.length === 0) return failed(refused("no file to zip"));
    if (entries.length > zipFileLimit)
      return failed(refused(`more than ${zipFileLimit} files`));
    const found = await Promise.all(
      entries.map((entry) => whole(ports.db, entry.hash)),
    );
    const problem = found.find((entry) => entry.kind === "problem");
    if (problem?.kind === "problem") return failed(problem.problem);
    const bytes = found.map((entry) =>
      entry.kind === "found"
        ? maskedBytes(entry.bytes).bytes
        : new Uint8Array(),
    );
    if (bytes.reduce((sum, part) => sum + part.length, 0) > downloadLimit)
      return failed(refused(`more than ${downloadLimit} bytes in one zip`));
    const names = uniqueNames(
      entries.map((entry, index) => safePath(entry.path, `file-${index + 1}`)),
    );
    return ok({
      filename: safeName(name, "run.zip").replace(/(\.zip)?$/i, ".zip"),
      contentType: "application/zip",
      parts: zipOf(
        names.map((entryName, index) => ({
          name: entryName,
          bytes: bytes[index] as Uint8Array,
        })),
      ),
    });
  };
