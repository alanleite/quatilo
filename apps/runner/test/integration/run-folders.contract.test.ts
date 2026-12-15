// Run folders and places on the real disk, through the same contract suite as
// the fake. The killed holder is a real process that takes a place and is
// killed with SIGKILL, so it never releases it.

import { afterEach, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createDiskRunFolders } from "../../src/adapters/disk-run-folders.ts";
import { systemClock } from "../../src/adapters/system-clock.ts";
import { runFoldersSuite } from "../../src/testing/run-folders.contract.ts";
import { neverCancelled, testOwner } from "../fixtures/requests.ts";
import { integrationFile } from "./setup.ts";

const file = integrationFile("run-folders", { credentials: false });
const holderScript = resolve(import.meta.dir, "place-holder.ts");
const retryMs = 50;
const made: string[] = [];
const holders: ReturnType<typeof Bun.spawn>[] = [];
let counter = 0;

test("disk: copies workspace configuration and skills without environment files", async () => {
  const root = join(file.folder(), `workspace-copy-${++counter}`);
  made.push(root);
  const workspace = join(root, "source");
  const runsFolder = join(root, "runs");
  mkdirSync(join(workspace, ".opencode", "skills"), { recursive: true });
  mkdirSync(runsFolder, { recursive: true });
  writeFileSync(join(workspace, ".env"), "secret");
  linkSync(join(workspace, ".env"), join(workspace, "alias"));
  writeFileSync(join(workspace, ".opencode", ".env.local"), "local-secret");
  linkSync(
    join(workspace, ".opencode", ".env.local"),
    join(workspace, "local-alias"),
  );
  writeFileSync(
    join(workspace, ".opencode", "skills", ".env"),
    "nested-secret",
  );
  linkSync(
    join(workspace, ".opencode", "skills", ".env"),
    join(workspace, "nested-alias"),
  );
  symlinkSync(".opencode/.env.local", join(workspace, "symbolic-alias"));
  symlinkSync(".opencode/skills", join(workspace, "symbolic-folder"));
  const outsideSecret = join(root, "outside-secret");
  writeFileSync(outsideSecret, "external-secret");
  symlinkSync(outsideSecret, join(workspace, ".env.external"));
  linkSync(outsideSecret, join(workspace, "external-alias"));
  symlinkSync(outsideSecret, join(workspace, "external-symbolic-alias"));
  writeFileSync(join(workspace, ".ENV.PRODUCTION"), "uppercase-secret");
  linkSync(
    join(workspace, ".ENV.PRODUCTION"),
    join(workspace, "uppercase-alias"),
  );
  mkdirSync(join(workspace, ".env.directory"));
  writeFileSync(join(workspace, ".env.directory", "file"), "directory-secret");
  linkSync(
    join(workspace, ".env.directory", "file"),
    join(workspace, "directory-alias"),
  );
  writeFileSync(join(workspace, "opencode.json"), "{}");
  writeFileSync(join(workspace, ".opencode", "skills", "skill.md"), "skill");
  const folders = createDiskRunFolders({
    runsFolder,
    runsAtOnce: 1,
    clock: systemClock,
    owner: testOwner(),
  });
  expect(
    await folders.create("run", { folders: [], files: [] }, async () => ({
      kind: "missing",
    })),
  ).toMatchObject({ kind: "created" });
  expect(await folders.copyWorkspace("run", workspace, runsFolder)).toBe(
    "copied",
  );
  const copy = join(runsFolder, "run", "workspace");
  expect(existsSync(join(copy, ".env"))).toBe(false);
  expect(existsSync(join(copy, "alias"))).toBe(false);
  expect(existsSync(join(copy, "local-alias"))).toBe(false);
  expect(existsSync(join(copy, "nested-alias"))).toBe(false);
  expect(existsSync(join(copy, "symbolic-alias"))).toBe(false);
  expect(existsSync(join(copy, "symbolic-folder", ".env"))).toBe(false);
  expect(existsSync(join(copy, "external-alias"))).toBe(false);
  expect(existsSync(join(copy, "external-symbolic-alias"))).toBe(false);
  expect(existsSync(join(copy, "uppercase-alias"))).toBe(false);
  expect(existsSync(join(copy, ".env.directory"))).toBe(false);
  expect(existsSync(join(copy, "directory-alias"))).toBe(false);
  expect(existsSync(join(copy, ".opencode", ".env.local"))).toBe(false);
  expect(existsSync(join(copy, ".opencode", "skills", ".env"))).toBe(false);
  expect(readFileSync(join(copy, "opencode.json"), "utf8")).toBe("{}");
  expect(
    readFileSync(join(copy, ".opencode", "skills", "skill.md"), "utf8"),
  ).toBe("skill");
  expect(readFileSync(join(workspace, ".env"), "utf8")).toBe("secret");
  const linkedWorkspace = join(root, "linked-workspace");
  symlinkSync(workspace, linkedWorkspace);
  expect(
    await folders.create("linked", { folders: [], files: [] }, async () => ({
      kind: "missing",
    })),
  ).toMatchObject({ kind: "created" });
  expect(
    await folders.copyWorkspace("linked", linkedWorkspace, runsFolder),
  ).toBe("copied");
  expect(lstatSync(join(runsFolder, "linked", "workspace")).isDirectory()).toBe(
    true,
  );
  expect(existsSync(join(runsFolder, "linked", "workspace", ".env"))).toBe(
    false,
  );
  const credentials = join(root, "credentials");
  mkdirSync(credentials);
  writeFileSync(
    join(credentials, "github-token"),
    "QUATILO_GITHUB_TOKEN=secret",
  );
  rmSync(join(workspace, ".env"));
  symlinkSync(join(credentials, "github-token"), join(workspace, ".env"));
  expect(await folders.copyWorkspace("run", workspace, credentials)).toBe(
    "failed",
  );
  rmSync(join(workspace, ".env"));
  expect(await folders.copyWorkspace("run", workspace, credentials)).toBe(
    "copied",
  );
  writeFileSync(join(runsFolder, ".env"), "not-an-ai-key");
  expect(await folders.copyWorkspace("run", workspace, runsFolder)).toBe(
    "failed",
  );
  rmSync(join(runsFolder, ".env"));
  expect(await folders.copyWorkspace("run", workspace, credentials)).toBe(
    "copied",
  );
  linkSync(
    join(workspace, ".opencode", ".env.local"),
    join(credentials, "alias"),
  );
  expect(await folders.copyWorkspace("run", workspace, credentials)).toBe(
    "failed",
  );
  rmSync(join(credentials, "alias"));
  expect(await folders.copyWorkspace("run", workspace, credentials)).toBe(
    "copied",
  );
  symlinkSync("github-token", join(credentials, "link"));
  expect(await folders.copyWorkspace("run", workspace, credentials)).toBe(
    "failed",
  );
  rmSync(join(credentials, "link"));
  expect(await folders.copyWorkspace("run", workspace, credentials)).toBe(
    "copied",
  );
  symlinkSync("absent", join(workspace, ".env.missing"));
  expect(await folders.copyWorkspace("run", workspace, credentials)).toBe(
    "failed",
  );
  rmSync(join(workspace, ".env.missing"));
  expect(await folders.copyWorkspace("run", workspace, credentials)).toBe(
    "copied",
  );
  expect(
    await folders.copyWorkspace("run", join(root, "missing"), credentials),
  ).toBe("failed");
  expect(
    await folders.copyWorkspace("run", workspace, join(root, "missing")),
  ).toBe("failed");
  const inaccessible = join(workspace, "inaccessible");
  mkdirSync(inaccessible);
  chmodSync(inaccessible, 0);
  try {
    if (process.getuid?.() !== 0)
      expect(await folders.copyWorkspace("run", workspace, credentials)).toBe(
        "failed",
      );
  } finally {
    chmodSync(inaccessible, 0o700);
  }
});

test("disk: excludes environment variants and a hard-link alias of the root .env", async () => {
  const root = join(file.folder(), `workspace-sentinels-${++counter}`);
  made.push(root);
  const workspace = join(root, "source");
  const runsFolder = join(root, "runs");
  const credentials = join(root, "credentials");
  mkdirSync(join(workspace, "nested"), { recursive: true });
  mkdirSync(runsFolder, { recursive: true });
  mkdirSync(credentials);
  for (const path of [".env", ".env.local", "nested/.ENV.production"])
    writeFileSync(join(workspace, path), `sentinel:${path}`);
  linkSync(join(workspace, ".env"), join(workspace, "nested", "root-alias"));
  writeFileSync(join(workspace, "nested", "safe.txt"), "safe");
  const folders = createDiskRunFolders({
    runsFolder,
    runsAtOnce: 1,
    clock: systemClock,
    owner: testOwner(),
  });
  expect(
    await folders.create("run", { folders: [], files: [] }, async () => ({
      kind: "missing",
    })),
  ).toMatchObject({ kind: "created" });
  expect(await folders.copyWorkspace("run", workspace, credentials)).toBe(
    "copied",
  );
  const copy = join(runsFolder, "run", "workspace");
  for (const path of [
    ".env",
    ".env.local",
    "nested/.ENV.production",
    "nested/root-alias",
  ])
    expect(existsSync(join(copy, path))).toBe(false);
  expect(readFileSync(join(copy, "nested", "safe.txt"), "utf8")).toBe("safe");
});

test("disk: excludes hard-link and symlink aliases of nested environment files", async () => {
  const root = join(file.folder(), `workspace-nested-aliases-${++counter}`);
  made.push(root);
  const workspace = join(root, "source");
  const runsFolder = join(root, "runs");
  const credentials = join(root, "credentials");
  mkdirSync(join(workspace, "nested"), { recursive: true });
  mkdirSync(runsFolder, { recursive: true });
  mkdirSync(credentials);
  const secret = join(workspace, "nested", ".env.local");
  writeFileSync(secret, "nested-sentinel-not-a-secret");
  linkSync(secret, join(workspace, "hard-alias"));
  symlinkSync("nested/.env.local", join(workspace, "symlink-alias"));
  writeFileSync(join(workspace, "safe.txt"), "safe");
  const folders = createDiskRunFolders({
    runsFolder,
    runsAtOnce: 1,
    clock: systemClock,
    owner: testOwner(),
  });
  expect(
    await folders.create("run", { folders: [], files: [] }, async () => ({
      kind: "missing",
    })),
  ).toMatchObject({ kind: "created" });
  expect(await folders.copyWorkspace("run", workspace, credentials)).toBe(
    "copied",
  );
  const copy = join(runsFolder, "run", "workspace");
  for (const path of ["nested/.env.local", "hard-alias", "symlink-alias"])
    expect(() => lstatSync(join(copy, path))).toThrow();
  expect(readFileSync(join(copy, "safe.txt"), "utf8")).toBe("safe");
});

afterEach(async () => {
  for (const holder of holders.splice(0)) {
    holder.kill("SIGKILL");
    await holder.exited;
  }
  for (const path of made.splice(0))
    rmSync(path, { recursive: true, force: true });
});

const holdInAnotherProcess = async (runsFolder: string, runsAtOnce: number) => {
  const holder = Bun.spawn(
    ["bun", holderScript, runsFolder, String(runsAtOnce)],
    {
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  holders.push(holder);
  const reader = holder.stdout.getReader();
  const { value } = await reader.read();
  reader.releaseLock();
  if (!new TextDecoder().decode(value).startsWith("held "))
    throw new Error("the holder process did not take a place");
  return {
    kill: async () => {
      holder.kill("SIGKILL");
      await holder.exited;
    },
  };
};

test("disk: a place's lock file that SQLite cannot lock for another reason than contention fails the take", async () => {
  counter += 1;
  const runsFolder = join(file.folder(), `case-${counter}`, "runs");
  made.push(join(file.folder(), `case-${counter}`));
  mkdirSync(join(runsFolder, "places"), { recursive: true });
  writeFileSync(
    join(runsFolder, "places", "0.lock"),
    "not a SQLite database ".repeat(8),
  );
  const folders = createDiskRunFolders({
    runsFolder,
    runsAtOnce: 1,
    clock: systemClock,
    retryMs,
    owner: testOwner(),
  });
  const late = new Promise<"pending">((done) =>
    setTimeout(() => done("pending"), retryMs * 10),
  );
  expect(await Promise.race([folders.takePlace(neverCancelled()), late])).toBe(
    "failed",
  );
});

runFoldersSuite(
  "disk",
  async (runsAtOnce) => {
    counter += 1;
    const caseFolder = join(file.folder(), `case-${counter}`);
    const runsFolder = join(caseFolder, "runs");
    const outside = join(caseFolder, "outside");
    mkdirSync(runsFolder, { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "secret.txt"), "outside the run folder");
    made.push(caseFolder);
    const owner = testOwner("serve");
    const create = (by = owner) =>
      createDiskRunFolders({
        runsFolder,
        runsAtOnce,
        clock: systemClock,
        retryMs,
        owner: by,
      });
    return {
      folders: create(),
      owner,
      another: create,
      bare: async (name) => {
        mkdirSync(join(runsFolder, name));
      },
      holdInAnotherProcess: () => holdInAnotherProcess(runsFolder, runsAtOnce),
      unwritablePlaces: async () => {
        // A places folder this user may read but not write: no lock file can
        // be created in it, which is a failure, not a place another run holds.
        const lockedRuns = join(caseFolder, "locked-runs");
        mkdirSync(join(lockedRuns, "places"), { recursive: true });
        chmodSync(join(lockedRuns, "places"), 0o500);
        return createDiskRunFolders({
          runsFolder: lockedRuns,
          runsAtOnce,
          clock: systemClock,
          retryMs,
          owner,
        });
      },
      plant: async (name, path, entry) => {
        const target = join(runsFolder, name, path);
        if (existsSync(target) && lstatSync(target).isDirectory())
          rmSync(target, { recursive: true, force: true });
        mkdirSync(dirname(target), { recursive: true });
        if (entry.kind === "file") writeFileSync(target, entry.text);
        else if (entry.kind === "folder") mkdirSync(target);
        else
          symlinkSync(
            path === "output/files" ? outside : join(outside, "secret.txt"),
            target,
          );
      },
      fileText: async (name, path) => {
        const target = join(runsFolder, name, path);
        return existsSync(target) ? readFileSync(target, "utf8") : null;
      },
    };
  },
  retryMs,
);
