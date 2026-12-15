// The data folder on the real disk; the state is readable only by its owner.
import { afterAll, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { files } from "../../src/adapters/files.ts";
import {
  filesContract,
  sampleJournal,
  sampleState,
} from "../../src/testing/files.contract.ts";

const roots: string[] = [];
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});
const root = () => {
  const r = mkdtempSync(join(tmpdir(), "quatilo-files-"));
  roots.push(r);
  return r;
};

filesContract("disk", async () => ({ files, root: root() }));

test("entries lists a link as a link without following it", async () => {
  const folder = root();
  const outside = root();
  writeFileSync(join(outside, "secret"), "x");
  symlinkSync(outside, join(folder, "away"));
  expect(await files.entries(folder)).toEqual([{ path: "away", kind: "link" }]);
});

test("state.json has mode 600", async () => {
  const folder = root();
  await files.writeState(folder, sampleState);
  expect(statSync(join(folder, "state.json")).mode & 0o777).toBe(0o600);
});

test("a created file and its new folders are private; makePrivate narrows an existing folder", async () => {
  const folder = root();
  expect(await files.createFile(join(folder, "a/b.yaml"), "x")).toBe("created");
  expect(statSync(join(folder, "a")).mode & 0o777).toBe(0o700);
  expect(statSync(join(folder, "a/b.yaml")).mode & 0o777).toBe(0o600);
  const open = join(folder, "open");
  mkdirSync(open, { mode: 0o755 });
  chmodSync(open, 0o755);
  await files.makePrivate(open);
  expect(statSync(open).mode & 0o777).toBe(0o700);
});

test("createFile never follows a link to replace its target", async () => {
  const folder = root();
  writeFileSync(join(folder, "target"), "kept");
  symlinkSync(join(folder, "target"), join(folder, "link"));
  expect(await files.createFile(join(folder, "link"), "new")).toBe("exists");
  expect(readFileSync(join(folder, "target"), "utf8")).toBe("kept");
});

test("a token is private and a link cannot overwrite another file", async () => {
  const folder = root();
  const token = join(folder, "token");
  await files.writeSecret(token, "secret");
  expect(statSync(token).mode & 0o777).toBe(0o600);
  const other = join(folder, "other");
  writeFileSync(other, "keep");
  const link = join(folder, "link");
  symlinkSync(other, link);
  await expect(files.writeSecret(link, "secret")).rejects.toThrow();
  expect(readFileSync(other, "utf8")).toBe("keep");
});

test("a killed upgrade releases its lock without erasing its journal", async () => {
  const folder = root();
  writeFileSync(join(folder, "upgrade-journal.json"), "saved journal", {
    mode: 0o600,
  });
  const module = join(import.meta.dir, "../../src/adapters/files.ts");
  const child = Bun.spawn(
    [
      process.execPath,
      "-e",
      `
        import { files } from ${JSON.stringify(module)};
        async function acquire() {
          const lock = await files.lockUpgrade(${JSON.stringify(folder)});
          if (lock.kind !== "locked") throw new Error(lock.kind);
          return new WeakRef(lock);
        }
        const lease = await acquire();
        do {
          await Bun.sleep(5);
          Bun.gc(true);
        } while (lease.deref() !== undefined);
        setInterval(() => {}, 1000);
        console.log("ready");
      `,
    ],
    { stdout: "pipe", stderr: "pipe", timeout: 10_000, killSignal: "SIGKILL" },
  );
  try {
    const reader = child.stdout
      .pipeThrough(new TextDecoderStream())
      .getReader();
    let output = "";
    while (!output.includes("\n")) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error(await new Response(child.stderr).text());
      output += chunk.value;
    }
    expect(output.trim()).toBe("ready");
    expect(child.exitCode).toBeNull();
    const contender = await files.lockUpgrade(folder);
    if (contender.kind === "locked") await contender.release();
    expect(contender.kind).toBe("busy");
    child.kill("SIGKILL");
    await child.exited;
    expect(readFileSync(join(folder, "upgrade-journal.json"), "utf8")).toBe(
      "saved journal",
    );
    const lock = await files.lockUpgrade(folder);
    expect(lock.kind).toBe("locked");
    if (lock.kind === "locked") await lock.release();
  } finally {
    if (child.exitCode === null) {
      child.kill("SIGKILL");
      await child.exited;
    }
  }
}, 15_000);

test("journal and upgrade lock links do not touch their targets", async () => {
  const folder = root();
  const other = join(folder, "other");
  writeFileSync(other, "keep");
  symlinkSync(other, join(folder, "upgrade-journal.json"));
  symlinkSync(other, join(folder, "upgrade.lock"));
  expect(await files.readJournal(folder)).toEqual({ kind: "invalid" });
  expect(await files.lockUpgrade(folder)).toEqual({ kind: "unavailable" });
  expect(readFileSync(other, "utf8")).toBe("keep");
});

test("a forced upgrade's recorded reason survives journal cleanup", async () => {
  const folder = root();
  const forced = {
    ...sampleJournal,
    phase: "restored" as const,
    forceUpgrade: true,
  };
  await files.writeJournal(folder, forced);
  expect(await files.clearJournal(folder, forced)).toBe(true);
  expect(await files.readJournal(folder)).toEqual({ kind: "missing" });
  const history = join(folder, "upgrade-history");
  const entries = readdirSync(history);
  expect(entries).toHaveLength(1);
  const archived = join(history, entries[0], "journal.json");
  expect(JSON.parse(readFileSync(archived, "utf8"))).toEqual(forced);
  expect(statSync(archived).mode & 0o777).toBe(0o600);
});
