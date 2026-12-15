import { constants } from "node:fs";
import { link, mkdtemp, open, rmdir, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  type Bundle,
  createArchiveReader,
  fingerprint,
  type Release,
  readManifest,
  readRelease,
  releasePlatforms,
  schemaFiles,
} from "@quatilo/release-schema";

type BundleInput = Readonly<{ manifest: unknown; archive: Uint8Array }>;

export async function releaseIndex(
  mac: BundleInput,
  linux: BundleInput,
  arm: BundleInput,
): Promise<Release> {
  const bundles: Bundle[] = [];
  for (const [index, item] of [mac, linux, arm].entries()) {
    const platform = releasePlatforms[index];
    if (!item) throw new Error(`missing ${platform} bundle`);
    const parsed = readManifest(item.manifest);
    if (parsed.kind !== "manifest" || parsed.value.platform !== platform)
      throw new Error(`invalid ${platform} manifest`);
    const digest = `sha256:${new Bun.CryptoHasher("sha256").update(item.archive).digest("hex")}`;
    const checked = await createArchiveReader().read(
      item.archive,
      parsed.value,
      digest,
    );
    if (checked.kind !== "files")
      throw new Error(`invalid ${platform} archive`);
    const sql = schemaFiles.map((file) => {
      const bytes = checked.files.get(file);
      if (!bytes) throw new Error(`missing ${file}`);
      return { file, text: new TextDecoder().decode(bytes) };
    });
    if (fingerprint(sql) !== parsed.value.schema)
      throw new Error(`${platform} schema differs from its files`);
    bundles.push({
      archive: `quatilo-${platform}.tar.gz`,
      digest,
      manifest: parsed.value,
    });
  }
  const version = bundles[0].manifest.version;
  const parsed = readRelease({
    ...(version === undefined ? {} : { version }),
    commit: bundles[0].manifest.commit,
    timestamp: bundles[0].manifest.timestamp,
    bundles: Object.fromEntries(
      releasePlatforms.map((platform, index) => [platform, bundles[index]]),
    ),
  });
  if (parsed.kind !== "release")
    throw new Error("platform manifests do not agree");
  return parsed.value;
}

async function read(path: string, limit: number): Promise<Uint8Array> {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > limit)
      throw new Error("release input exceeds the limit");
    const bytes = new Uint8Array(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const part = await file.read(
        bytes,
        offset,
        bytes.length - offset,
        offset,
      );
      if (!part.bytesRead) throw new Error("release input changed");
      offset += part.bytesRead;
    }
    if ((await file.read(new Uint8Array(1), 0, 1, offset)).bytesRead)
      throw new Error("release input changed");
    const after = await file.stat();
    if (
      info.size !== after.size ||
      info.mtimeMs !== after.mtimeMs ||
      info.ctimeMs !== after.ctimeMs
    )
      throw new Error("release input changed");
    return bytes;
  } finally {
    await file.close();
  }
}

if (import.meta.main) {
  const [
    macManifest,
    macArchive,
    linuxManifest,
    linuxArchive,
    armManifest,
    armArchive,
    output,
    ...extra
  ] = process.argv.slice(2);
  if (
    !macManifest ||
    !macArchive ||
    !linuxManifest ||
    !linuxArchive ||
    !armManifest ||
    !armArchive ||
    !output ||
    extra.length
  ) {
    console.error(
      "usage: bun scripts/release-index.ts <mac-manifest> <mac-archive> <linux-x64-manifest> <linux-x64-archive> <linux-arm64-manifest> <linux-arm64-archive> <output>",
    );
    process.exit(2);
  }
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const result = await releaseIndex(
      {
        manifest: JSON.parse(
          decoder.decode(await read(macManifest, 1024 * 1024)),
        ),
        archive: await read(macArchive, 1024 * 1024 * 1024 + 16 * 1024 * 1024),
      },
      {
        manifest: JSON.parse(
          decoder.decode(await read(linuxManifest, 1024 * 1024)),
        ),
        archive: await read(
          linuxArchive,
          1024 * 1024 * 1024 + 16 * 1024 * 1024,
        ),
      },
      {
        manifest: JSON.parse(
          decoder.decode(await read(armManifest, 1024 * 1024)),
        ),
        archive: await read(armArchive, 1024 * 1024 * 1024 + 16 * 1024 * 1024),
      },
    );
    const target = resolve(output);
    const folder = await mkdtemp(join(dirname(target), ".quatilo-index-"));
    const temporary = join(folder, "release.json");
    try {
      const file = await open(
        temporary,
        constants.O_WRONLY |
          constants.O_CREAT |
          constants.O_EXCL |
          constants.O_NOFOLLOW,
        0o600,
      );
      try {
        await file.writeFile(`${JSON.stringify(result)}\n`);
        await file.sync();
      } finally {
        await file.close();
      }
      await link(temporary, target);
    } finally {
      await unlink(temporary).catch((error) => {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      });
      await rmdir(folder);
    }
  } catch {
    console.error("release index creation failed");
    process.exit(1);
  }
}
