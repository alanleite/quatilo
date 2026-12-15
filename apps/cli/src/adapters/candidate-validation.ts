import { constants, type BigIntStats } from "node:fs";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { Installation } from "../ports";

const same = (a: BigIntStats, b: BigIntStats) =>
  a.dev === b.dev &&
  a.ino === b.ino &&
  a.size === b.size &&
  a.mtimeNs === b.mtimeNs &&
  a.ctimeNs === b.ctimeNs &&
  a.mode === b.mode;

async function snapshot(paths: readonly string[]): Promise<string> {
  const hash = new Bun.CryptoHasher("sha256");
  // shortcut: snapshots cap at 100k entries and 4 GiB, raise after measuring larger workspaces.
  let count = 0;
  let total = 0n;
  async function visit(
    path: string,
    ancestors: ReadonlySet<string>,
  ): Promise<void> {
    if (++count > 100_000)
      throw new Error(`${path}: snapshot entry limit exceeded`);
    const before = await lstat(path, { bigint: true });
    hash.update(
      `${path}\0${before.dev}\0${before.ino}\0${before.mode}\0${before.size}\0${before.mtimeNs}\0${before.ctimeNs}\0`,
    );
    if (before.isSymbolicLink()) {
      const target = await realpath(path);
      hash.update(`${target}\0`);
      await visit(target, ancestors);
    } else if (before.isDirectory()) {
      const canonical = await realpath(path);
      if (ancestors.has(canonical))
        throw new Error(`${path}: symbolic-link cycle`);
      const next = new Set(ancestors);
      next.add(canonical);
      for (const name of (await readdir(path)).toSorted())
        await visit(join(path, name), next);
    } else if (before.isFile()) {
      total += before.size;
      if (total > 4n * 1024n * 1024n * 1024n)
        throw new Error(`${path}: snapshot size limit exceeded`);
      const file = await open(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        if (!same(before, await file.stat({ bigint: true })))
          throw new Error(`${path}: changed during snapshot`);
        const buffer = new Uint8Array(64 * 1024);
        let read = 0n;
        for (;;) {
          const { bytesRead } = await file.read(buffer, 0, buffer.length, null);
          if (bytesRead === 0) break;
          read += BigInt(bytesRead);
          if (read > before.size)
            throw new Error(`${path}: changed during snapshot`);
          hash.update(buffer.subarray(0, bytesRead));
        }
        if (!same(before, await file.stat({ bigint: true })))
          throw new Error(`${path}: changed during snapshot`);
      } finally {
        await file.close();
      }
    } else {
      throw new Error(`${path}: unsupported workspace entry`);
    }
    if (!same(before, await lstat(path, { bigint: true })))
      throw new Error(`${path}: changed during snapshot`);
  }
  for (const path of paths) await visit(path, new Set());
  return hash.digest("hex");
}

async function diagnostics(
  stream: ReadableStream<Uint8Array>,
): Promise<string> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    total += next.value.length;
    if (total > 1024 * 1024) {
      await reader.cancel();
      throw new Error("validator output limit exceeded");
    }
    chunks.push(next.value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export function createCandidateValidator(
  input: Readonly<{
    workspace: string;
    services: readonly ("studio" | "orchestrator" | "runner" | "studio-web")[];
    runnerConfig?: string;
    studioUrl?: string;
    extraPaths?: readonly string[];
    serviceArgs?: ReadonlyMap<string, readonly string[]>;
  }>,
): Installation["validate"] {
  return async (candidate) => {
    const { workspace, runnerConfig, studioUrl } = input;
    const services = [...input.services];
    if (
      services.length === 0 ||
      new Set(services).size !== services.length ||
      services.some(
        (name) =>
          !["studio", "orchestrator", "runner", "studio-web"].includes(name),
      ) ||
      (services.includes("runner") && !runnerConfig) ||
      (services.includes("studio-web") && !studioUrl)
    )
      return ["local services and their validation settings are required"];
    const paths = [
      workspace,
      ...(services.includes("runner") && runnerConfig ? [runnerConfig] : []),
      ...(input.extraPaths ?? []),
    ];
    if (!isAbsolute(candidate) || paths.some((path) => !isAbsolute(path)))
      return ["candidate and configuration paths must be absolute"];
    let before: string;
    try {
      before = await snapshot(paths);
    } catch (error) {
      return [`configuration snapshot failed: ${String(error)}`];
    }
    for (const program of services) {
      const args = input.serviceArgs?.get(program) ?? [
        "--workspace",
        workspace,
        ...(program === "runner" ? ["--config", runnerConfig as string] : []),
        ...(program === "studio-web" ? ["--studio", studioUrl as string] : []),
      ];
      let child: ReturnType<typeof Bun.spawn> | null = null;
      try {
        const running = Bun.spawn(
          [join(candidate, program), "validate", ...args],
          {
            cwd: candidate,
            env: { PATH: process.env.PATH ?? "", LANG: "C" },
            stdin: "ignore",
            stdout: "ignore",
            stderr: "pipe",
            signal: AbortSignal.timeout(120_000),
          },
        );
        child = running;
        const [code, error] = await Promise.all([
          running.exited,
          diagnostics(running.stderr),
        ]);
        if (code !== 0)
          return [error.trim() || `${program}: validation failed`];
      } catch {
        if (child) {
          child.kill();
          await child.exited;
        }
        return [`${program}: validation could not complete`];
      }
    }
    try {
      if ((await snapshot(paths)) !== before)
        return ["workspace or configuration changed during validation"];
    } catch (error) {
      return [`configuration snapshot failed: ${String(error)}`];
    }
    return [];
  };
}
