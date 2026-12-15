import { constants } from "node:fs";
import { link, lstat, mkdtemp, open, rmdir, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  createArchiveReader,
  maximumBundleBytes,
  maximumFileBytes,
  readManifest,
} from "@quatilo/release-schema";

export async function releaseArchive(
  bundle: string,
  rawManifest: unknown,
  output: string,
): Promise<void> {
  const parsed = readManifest(rawManifest);
  if (parsed.kind !== "manifest") throw new Error("invalid release manifest");
  const files: Record<string, Uint8Array> = {};
  const sources: { name: string; path: string; size: number }[] = [];
  let total = 0;
  for (const name of Object.keys(parsed.value.files)) {
    const parts = name.split("/");
    let path = resolve(bundle);
    let size = 0;
    for (let i = 0; i < parts.length; i++) {
      path = join(path, parts[i]);
      const entry = await lstat(path);
      if (
        entry.isSymbolicLink() ||
        (i < parts.length - 1 && !entry.isDirectory())
      )
        throw new Error(`invalid bundle path: ${name}`);
      if (i === parts.length - 1 && !entry.isFile())
        throw new Error(`not a bundle file: ${name}`);
      if (i === parts.length - 1) {
        size = entry.size;
        total += size;
        if (size > maximumFileBytes || total > maximumBundleBytes)
          throw new Error(`bundle size limit exceeded: ${name}`);
      }
    }
    sources.push({ name, path, size });
  }
  for (const { name, path, size } of sources) {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const opened = await file.stat();
      if (!opened.isFile() || opened.size !== size)
        throw new Error(`bundle file changed: ${name}`);
      const bytes = new Uint8Array(size);
      let offset = 0;
      while (offset < size) {
        const { bytesRead } = await file.read(
          bytes,
          offset,
          size - offset,
          offset,
        );
        if (bytesRead === 0) throw new Error(`bundle file changed: ${name}`);
        offset += bytesRead;
      }
      if ((await file.read(new Uint8Array(1), 0, 1, size)).bytesRead !== 0)
        throw new Error(`bundle file changed: ${name}`);
      const digest = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
      if (`sha256:${digest}` !== parsed.value.files[name])
        throw new Error(`bundle digest differs for ${name}`);
      files[name] = bytes;
    } finally {
      await file.close();
    }
  }
  const target = resolve(output);
  const folder = await mkdtemp(join(dirname(target), ".quatilo-archive-"));
  const temporary = join(folder, "release.tar.gz");
  const errors: unknown[] = [];
  try {
    await Bun.Archive.write(temporary, files, { compress: "gzip" });
    for (const name of Object.keys(files)) delete files[name];
    const compressed = new Uint8Array(await Bun.file(temporary).arrayBuffer());
    const digest = `sha256:${new Bun.CryptoHasher("sha256").update(compressed).digest("hex")}`;
    const checked = await createArchiveReader().read(
      compressed,
      parsed.value,
      digest,
    );
    if (checked.kind !== "files")
      throw new Error("archive verification failed");
    await link(temporary, target);
  } catch (error) {
    errors.push(error);
  }
  try {
    await unlink(temporary);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") errors.push(error);
  }
  try {
    await rmdir(folder);
  } catch (error) {
    errors.push(error);
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1)
    throw new AggregateError(errors, "archive and cleanup failed");
}

if (import.meta.main) {
  const [bundle, manifest, output, ...extra] = process.argv.slice(2);
  if (!bundle || !manifest || !output || extra.length > 0) {
    console.error(
      "usage: bun scripts/release-archive.ts <bundle> <manifest.json> <new-archive>",
    );
    process.exit(2);
  }
  try {
    await releaseArchive(bundle, await Bun.file(manifest).json(), output);
  } catch (error) {
    console.error(`release archive failed: ${(error as Error).message}`);
    process.exit(1);
  }
}
