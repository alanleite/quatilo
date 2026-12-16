import { describe, expect, test } from "bun:test";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import {
  currentUser,
  missingImage,
  pinnedImage,
  testRunnerName,
  uniqueRunId,
} from "../fixtures/requests.ts";
import { type StandIn, startGitHubStandIn } from "./github-stand-in.ts";
import { mainModel } from "./opencode-container.ts";
import {
  credentialsPath,
  fixtureWorkspace,
  integrationFile,
  repoRoot,
  runnerContainers,
  sessionWorkspace,
} from "./setup.ts";

const file = integrationFile("run-step-e2e", { credentials: true });
const mainTs = resolve(import.meta.dir, "../../src/main.ts");

const sha256Hex = (bytes: Uint8Array | string): string =>
  createHash("sha256").update(bytes).digest("hex");

type Json = Record<string, unknown>;

type RunPaths = Readonly<{
  root: string;
  runs: string;
  store: string;
  out: string;
  config: string;
  step: string;
  runId: string;
  container: string;
}>;

const inputs = {
  "brief.md": "# Brief\n\nCheckout errors go unnoticed.\n",
  "images/flow.txt": "start -> pay -> done\n",
  "library/589d7b1a-8f06-4a77-89d5-680319a094c8/reference.png": new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 255,
  ]),
};

/** A fresh folder for one command: runs folder, store with the inputs, config and step files. */
function prepare(
  label: string,
  options: Readonly<{
    config?: Json;
    session?: Json;
    request?: Json;
    runs?: string;
  }> = {},
): RunPaths {
  const root = join(file.folder(), label);
  const runs = options.runs ?? join(root, "runs");
  const store = join(root, "store");
  mkdirSync(runs, { recursive: true });
  mkdirSync(join(store, "sha256"), { recursive: true });
  const files = Object.entries(inputs).map(([path, text]) => {
    const hex = sha256Hex(text);
    writeFileSync(join(store, "sha256", hex), text);
    return { path, hash: `sha256:${hex}` };
  });
  const runId = uniqueRunId("e2e");
  const config = join(root, "config.json");
  writeFileSync(
    config,
    JSON.stringify({
      name: testRunnerName,
      image: pinnedImage,
      runsFolder: runs,
      credentialsFolder: credentialsPath(),
      memoryMiB: 1024,
      cpus: 1,
      processLimit: 256,
      stopGraceSeconds: 10,
      unreachableGraceSeconds: 60,
      ...options.config,
    }),
  );
  const step = join(root, "step.json");
  writeFileSync(
    step,
    JSON.stringify({
      runId,
      attempt: 1,
      session: {
        instructions: "Follow the skill exactly.",
        skill: "write-output",
        model: mainModel,
        contextLimit: 200000,
        timeoutSeconds: 300,
        ...options.session,
      },
      versions: [{ name: "brief", version: 1, files }],
      input: { comment: "Keep the first release small." },
      ...options.request,
    }),
  );
  return {
    root,
    runs,
    store,
    out: join(root, "result.json"),
    config,
    step,
    runId,
    container: `quatilo-run-${runId}-1`,
  };
}

const runArgs = (p: RunPaths, extra: readonly string[] = []): string[] => [
  "run-step",
  "--config",
  p.config,
  "--step",
  p.step,
  "--workspace",
  sessionWorkspace(),
  "--store",
  p.store,
  "--out",
  p.out,
  ...extra,
];

type Ended = Readonly<{
  code: number | null;
  stdout: string;
  stderr: string;
  events: readonly Json[];
  /** Standard output lines that are not JSON objects. */
  notJson: readonly string[];
  ms: number;
}>;

type Started = Readonly<{
  child: ChildProcess;
  /** Resolves with the first event of this type on standard output. */
  event: (type: string) => Promise<Json>;
  ended: Promise<Ended>;
}>;

/** Starts the command as its own process group, like a command in a terminal. */
function start(
  args: readonly string[],
  command: readonly string[] = ["bun", mainTs],
  cwd = repoRoot,
): Started {
  const begun = Date.now();
  const [bin, ...rest] = command;
  const child = spawn(bin ?? "bun", [...rest, ...args], {
    cwd,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  const events: Json[] = [];
  const notJson: string[] = [];
  const waiters: { type: string; resolve: (e: Json) => void }[] = [];
  let partial = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf8");
    partial += chunk.toString("utf8");
    const lines = partial.split("\n");
    partial = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim() === "") continue;
      try {
        const event = JSON.parse(line) as Json;
        events.push(event);
        for (const w of waiters.filter((w) => w.type === event.type))
          w.resolve(event);
      } catch {
        notJson.push(line);
      }
    }
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  const ended = new Promise<Ended>((done) =>
    child.on("close", (code) => {
      if (partial.trim() !== "") notJson.push(partial);
      done({
        code,
        stdout,
        stderr,
        events,
        notJson,
        ms: Date.now() - begun,
      });
    }),
  );
  return {
    child,
    event: (type) => {
      const seen = events.find((e) => e.type === type);
      if (seen) return Promise.resolve(seen);
      return new Promise((resolveEvent) =>
        waiters.push({ type, resolve: resolveEvent }),
      );
    },
    ended,
  };
}

const run = (args: readonly string[]) => start(args).ended;

const readJson = (path: string): Json =>
  JSON.parse(readFileSync(path, "utf8")) as Json;

const containerListed = (name: string): boolean =>
  String(
    spawnSync("docker", [
      "ps",
      "--all",
      "--filter",
      `name=^/${name}$`,
      "--format",
      "{{.Names}}",
    ]).stdout,
  ).trim() !== "";

/** Only the places' lock files may stay in a runs folder. */
const runFoldersLeft = (runs: string): string[] =>
  existsSync(runs) ? readdirSync(runs).filter((f) => f !== "places") : [];

const stored = (p: RunPaths, hash: string): Uint8Array => {
  const hex = hash.slice("sha256:".length);
  const bytes = readFileSync(join(p.store, "sha256", hex));
  expect(sha256Hex(bytes)).toBe(hex);
  return bytes;
};

type EvidenceSession = {
  id: string;
  parentId: string | null;
  agent: string | null;
  model: string | null;
  messages: { type?: string }[];
  usage: { inputTokens: number; outputTokens: number } | null;
};
type Evidence = { sessions: EvidenceSession[]; unreadable: string[] };

const evidenceOf = (p: RunPaths, result: Json): Evidence | null => {
  const evidence = result.evidence as { messages: string } | null;
  if (evidence === null) return null;
  return JSON.parse(
    new TextDecoder().decode(stored(p, evidence.messages)),
  ) as Evidence;
};

/** The token of the code runs: the probe looks for it inside the container. */
const e2eToken = "quatilo-e2e-token-not-a-secret";

/** Git for the test's own remote, free of the machine's configuration. */
function testGit(args: readonly string[], cwd?: string): string {
  const ran = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    },
  });
  if (ran.status !== 0)
    throw new Error(`git ${args.join(" ")}: ${ran.stderr || ran.stdout}`);
  return ran.stdout;
}

type CodeSetup = Readonly<{
  workspace: string;
  remote: string;
  baseHead: string;
  branch: string;
  standIn: StandIn;
  /** The command's arguments with the code workspace in place of the fixture's. */
  args: (extra?: readonly string[]) => string[];
}>;

/**
 * Makes `p` a code run (spec 015): a local bare repository as the web
 * service's remote, a copy of the test workspace declaring it, a token file
 * and a cache outside every mounted folder, and a local stand-in of GitHub's
 * API; then rewrites the configuration and the step with `code`.
 */
function codeSetup(
  p: RunPaths,
  options: Readonly<{
    service?: Record<string, unknown>;
    code?: Record<string, unknown>;
    config?: Record<string, unknown> | null;
  }> = {},
): CodeSetup {
  const remote = join(p.root, "remotes", "acme", "shop.git");
  mkdirSync(remote, { recursive: true });
  testGit(["init", "--bare", "-q", "--initial-branch=main", remote]);
  const work = join(p.root, "remote-work");
  testGit(["init", "-q", "--initial-branch=main", work]);
  writeFileSync(join(work, "README.md"), "shop\n");
  testGit(["add", "-A"], work);
  testGit(["commit", "-q", "-m", "start"], work);
  testGit(["push", "-q", remote, "main"], work);
  rmSync(work, { recursive: true, force: true });
  const baseHead = testGit([`--git-dir=${remote}`, "rev-parse", "main"]).trim();
  const workspace = join(p.root, "workspace");
  const base = sessionWorkspace();
  cpSync(base, workspace, { recursive: true });
  writeFileSync(join(workspace, ".env"), `QUATILO_GITHUB_TOKEN=${e2eToken}\n`);
  mkdirSync(join(workspace, "services"), { recursive: true });
  writeFileSync(
    join(workspace, "services", "web.yaml"),
    Object.entries({
      version: 1,
      id: "web",
      repository: remote,
      branch: "main",
      ...options.service,
    })
      .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
      .join("\n"),
  );
  const tokenFile = join(p.root, "token");
  writeFileSync(tokenFile, `${e2eToken}\n`);
  const cache = join(p.root, "cache");
  mkdirSync(cache, { recursive: true });
  const standIn = startGitHubStandIn();
  const config = readJson(p.config);
  writeFileSync(
    p.config,
    JSON.stringify({
      ...config,
      ...(options.config === null
        ? {}
        : {
            code: { tokenFile, cacheFolder: cache, apiUrl: standIn.url },
            ...options.config,
          }),
    }),
  );
  const branch = `quatilo/${p.runId}`;
  const step = readJson(p.step);
  writeFileSync(
    p.step,
    JSON.stringify({ ...step, code: { branch, ...options.code } }),
  );
  return {
    workspace,
    remote,
    baseHead,
    branch,
    standIn,
    args: (extra = []) =>
      runArgs(p, extra).map((a) => (a === base ? workspace : a)),
  };
}

const expectRefused = async (
  ended: Ended,
  p: RunPaths,
  problem: RegExp,
): Promise<void> => {
  expect(ended.code).toBe(2);
  expect(ended.stderr).toMatch(problem);
  expect(ended.events).toEqual([]);
  expect(ended.notJson).toEqual([]);
  expect(existsSync(p.out)).toBe(false);
  expect(readdirSync(p.runs)).toEqual([]);
};

describe("run-step end to end, with no model call", () => {
  test("an invalid request starts nothing and exits 2", async () => {
    const p = prepare("invalid-request", { request: { runId: "Not Safe" } });
    try {
      await expectRefused(await run(runArgs(p)), p, /runId/);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test("invalid arguments start nothing and exit 2", async () => {
    const p = prepare("invalid-arguments");
    try {
      const missing = await run(runArgs(p).slice(0, -2));
      await expectRefused(missing, p, /--out is missing/);
      const unknown = await run([...runArgs(p), "--bogus"]);
      await expectRefused(unknown, p, /unknown argument --bogus/);
      const repeated = await run([...runArgs(p), "--keep", "--keep"]);
      await expectRefused(repeated, p, /--keep is repeated/);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test("an invalid configuration starts nothing and exits 2", async () => {
    const p = prepare("invalid-config", { config: { cpu: 2 } });
    try {
      await expectRefused(await run(runArgs(p)), p, /configuration/);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test("a name that breaks the rule starts nothing and exits 2 (spec 006, FR-002)", async () => {
    const p = prepare("invalid-name", { config: { name: "Bad_Name" } });
    try {
      await expectRefused(await run(runArgs(p)), p, /configuration name/);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test("a missing workspace or store folder starts nothing and exits 2", async () => {
    const p = prepare("missing-folders");
    try {
      const args = runArgs(p);
      const noWorkspace = args.map((a) =>
        a === sessionWorkspace() ? join(p.root, "no-workspace") : a,
      );
      await expectRefused(await run(noWorkspace), p, /--workspace/);
      const noStore = args.map((a) =>
        a === p.store ? join(p.root, "no-store") : a,
      );
      await expectRefused(await run(noStore), p, /--store/);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test("an existing --out is refused and left unchanged, exit 2", async () => {
    const p = prepare("existing-out");
    try {
      writeFileSync(p.out, "old result");
      const ended = await run(runArgs(p));
      expect(ended.code).toBe(2);
      expect(ended.stderr).toMatch(/already exists/);
      expect(readFileSync(p.out, "utf8")).toBe("old result");
      expect(readdirSync(p.runs)).toEqual([]);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test.each([
    [
      "a Runner without code configuration",
      { config: null },
      /no code configuration/,
    ],
    [
      "a branch that is the service's base branch",
      { code: { branch: "main" } },
      /is the base branch of the service web/,
    ],
    [
      "an invalid service file",
      { service: { metrics: ["errors"] } },
      /services\/web\.yaml: \(root\): Unrecognized key: "metrics"/,
    ],
  ] as const)(
    "a code request refused for %s starts nothing and exits 2 (spec 015)",
    async (_, options, problem) => {
      const p = prepare(
        `code-refused-${Math.random().toString(36).slice(2, 8)}`,
      );
      const c = codeSetup(p, options);
      try {
        await expectRefused(await run(c.args()), p, problem);
        expect(c.standIn.requests()).toEqual([]);
        expect(
          testGit([`--git-dir=${c.remote}`, "for-each-ref", "refs/heads"])
            .trim()
            .split("\n"),
        ).toHaveLength(1);
      } finally {
        await c.standIn.stop();
        rmSync(p.root, { recursive: true, force: true });
      }
    },
  );

  test("a token file inside the runs folder refuses the configuration with exit 2 (spec 015, FR-021)", async () => {
    const p = prepare("code-token-inside");
    const c = codeSetup(p);
    try {
      const inside = join(p.runs, "token");
      writeFileSync(inside, `${e2eToken}\n`);
      const config = readJson(p.config);
      writeFileSync(
        p.config,
        JSON.stringify({
          ...config,
          code: { ...(config.code as Json), tokenFile: inside },
        }),
      );
      const ended = await run(c.args());
      expect(ended.code).toBe(2);
      expect(ended.stderr).toMatch(
        /code\.tokenFile: .* lies inside the runs folder/,
      );
      expect(ended.events).toEqual([]);
      expect(existsSync(p.out)).toBe(false);
      rmSync(inside);
    } finally {
      await c.standIn.stop();
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test("an App private key inside the runs folder is refused before a session starts", async () => {
    const p = prepare("app-key-inside");
    const c = codeSetup(p);
    try {
      const inside = join(p.runs, "app.pem");
      writeFileSync(inside, "test-key-sentinel");
      const config = readJson(p.config);
      const oldCode = config.code as Json;
      writeFileSync(
        p.config,
        JSON.stringify({
          ...config,
          code: {
            cacheFolder: oldCode.cacheFolder,
            apiUrl: oldCode.apiUrl,
            app: {
              appId: "123",
              installationId: "456",
              privateKeyFile: inside,
            },
          },
        }),
      );
      const ended = await run(c.args());
      expect(ended.code).toBe(2);
      expect(ended.stderr).toMatch(/lies inside the runs folder/);
      expect(ended.stderr).not.toContain("test-key-sentinel");
      expect(ended.events).toEqual([]);
      expect(existsSync(p.out)).toBe(false);
    } finally {
      await c.standIn.stop();
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test("a skill missing from the workspace starts nothing and exits 2", async () => {
    const p = prepare("missing-skill", { session: { skill: "no-such-skill" } });
    try {
      await expectRefused(await run(runArgs(p)), p, /no-such-skill/);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test("a workspace without .opencode/.gitignore starts nothing and exits 2", async () => {
    const p = prepare("no-gitignore");
    try {
      const workspace = join(p.root, "workspace");
      cpSync(fixtureWorkspace, workspace, { recursive: true });
      rmSync(join(workspace, ".opencode", ".gitignore"));
      const args = runArgs(p).map((a) =>
        a === sessionWorkspace() ? workspace : a,
      );
      await expectRefused(await run(args), p, /\.gitignore/);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test("a --workspace with a comma starts nothing and exits 2", async () => {
    const p = prepare("comma-workspace");
    try {
      const workspace = join(p.root, "a,b", "workspace");
      cpSync(fixtureWorkspace, workspace, { recursive: true });
      const args = runArgs(p).map((a) =>
        a === sessionWorkspace() ? workspace : a,
      );
      await expectRefused(await run(args), p, /--workspace.*comma/);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test("an image missing from the machine gives image-missing, never pulled, nothing left", async () => {
    const p = prepare("image-missing", { config: { image: missingImage } });
    try {
      const ended = await run(runArgs(p));
      expect(ended.code).toBe(1);
      expect(ended.notJson).toEqual([]);
      const result = readJson(p.out);
      expect(result).toMatchObject({
        runId: p.runId,
        attempt: 1,
        outcome: "failed",
        diagnostic: "image-missing",
        output: null,
        usage: null,
        evidence: null,
      });
      expect(ended.events.map((e) => e.type)).toEqual([
        "run.validated",
        "run.waiting-for-place",
        "run.place-taken",
        "run.prepared",
        "run.finished",
      ]);
      expect(
        spawnSync("docker", ["image", "inspect", missingImage]).status,
      ).not.toBe(0);
      expect(containerListed(p.container)).toBe(false);
      expect(runFoldersLeft(p.runs)).toEqual([]);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test("missing input fails preparation after creating the run folder and cleans it", async () => {
    const p = prepare("preparation-missing-input");
    try {
      rmSync(join(p.store, "sha256", sha256Hex(inputs["brief.md"])));
      const ended = await run(runArgs(p));
      expect(ended.code).toBe(1);
      expect(readJson(p.out)).toMatchObject({
        outcome: "failed",
        diagnostic: "content-missing",
        output: null,
      });
      expect(ended.events.map((e) => e.type)).toEqual([
        "run.validated",
        "run.waiting-for-place",
        "run.place-taken",
        "run.finished",
      ]);
      expect(containerListed(p.container)).toBe(false);
      expect(runFoldersLeft(p.runs)).toEqual([]);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  });

  test("through the root script from the repository root, relative paths resolve there: an invalid argument exits 2, a missing image exits 1 with image-missing", async () => {
    const p = prepare("root-script", { config: { image: missingImage } });
    try {
      // Paths relative to the caller's directory, as quickstart.md runs it.
      const rel = (path: string): string => {
        const r = relative(repoRoot, path);
        expect(isAbsolute(r)).toBe(false);
        expect(r.startsWith("..")).toBe(false);
        return r;
      };
      const relativeArgs = [
        "run-step",
        "--config",
        rel(p.config),
        "--step",
        rel(p.step),
        "--workspace",
        rel(fixtureWorkspace),
        "--store",
        rel(p.store),
        "--out",
        rel(p.out),
      ];
      const root = ["bun", "run", "runner"];
      const bogus = await start([...relativeArgs, "--bogus"], root, repoRoot)
        .ended;
      expect(bogus.code).toBe(2);
      expect(bogus.notJson).toEqual([]);
      expect(bogus.events).toEqual([]);
      expect(bogus.stderr).toMatch(/unknown argument --bogus/);
      expect(existsSync(p.out)).toBe(false);

      // Valid relative paths reach the run, which ends before any model call.
      const ended = await start(relativeArgs, root, repoRoot).ended;
      expect(ended.notJson).toEqual([]);
      expect(ended.code).toBe(1);
      expect(readJson(p.out)).toMatchObject({
        runId: p.runId,
        attempt: 1,
        outcome: "failed",
        diagnostic: "image-missing",
        output: null,
        usage: null,
        evidence: null,
      });
      expect(ended.events.map((e) => e.type)).toEqual([
        "run.validated",
        "run.waiting-for-place",
        "run.place-taken",
        "run.prepared",
        "run.finished",
      ]);
      expect(containerListed(p.container)).toBe(false);
      expect(runFoldersLeft(p.runs)).toEqual([]);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  });
});

describe("run-step end to end, with scripted model responses", () => {
  test("two successful containers have independent temporary markers and clean their folders", async () => {
    const shared = join(file.folder(), "isolated-runs");
    const runs = ["first", "second"].map((label) =>
      prepare(`isolated-${label}`, { runs: shared }),
    );
    try {
      for (const p of runs) {
        const workspace = join(p.root, "workspace");
        cpSync(sessionWorkspace(), workspace, { recursive: true });
        writeFileSync(
          join(workspace, "scripts", "write-output.sh"),
          [
            "#!/bin/sh",
            "set -eu",
            "test ! -e /tmp/quatilo-isolation-marker",
            "printf '%s' marker > /tmp/quatilo-isolation-marker",
            "mkdir -p /run/output/files",
            "cat /tmp/quatilo-isolation-marker > /run/output/files/marker.txt",
          ].join("\n"),
        );
        const args = runArgs(p).map((arg) =>
          arg === sessionWorkspace() ? workspace : arg,
        );
        const ended = await run(args);
        expect(ended.code).toBe(0);
        expect(ended.events.map((e) => e.type)).toContain(
          "run.container-started",
        );
        const result = readJson(p.out);
        expect(result).toMatchObject({
          outcome: "succeeded",
          diagnostic: null,
        });
        const output = result.output as {
          files: { path: string; hash: string }[];
        };
        const marker = output.files.find(
          (entry) => entry.path === "marker.txt",
        );
        expect(marker).toBeDefined();
        expect(new TextDecoder().decode(stored(p, marker?.hash ?? ""))).toBe(
          "marker",
        );
        expect(containerListed(p.container)).toBe(false);
        expect(runFoldersLeft(shared)).toEqual([]);
      }
    } finally {
      for (const p of runs) rmSync(p.root, { recursive: true, force: true });
      rmSync(shared, { recursive: true, force: true });
    }
  }, 240_000);

  test("the simple run with --keep, a code session: result, store, evidence, events, probe, the branch pushed, the pull request, kept folder, no container", async () => {
    const p = prepare("simple", {
      session: {
        instructions:
          "Run `sh /run/workspace/scripts/write-output.sh && sh /run/workspace/scripts/edit-repos.sh && sh /run/workspace/scripts/probe.sh` with the bash tool in one call, then reply done.",
      },
    });
    const c = codeSetup(p, {
      code: {
        pullRequest: {
          title: "feat: Edit the shop",
          links: "- [Artifact art-1](https://studio.example/#/artifacts/art-1)",
          footer: "Execution run exec-1, step implement, attempt 1.",
        },
      },
    });
    try {
      const ended = await run(c.args(["--keep"]));
      const result = readJson(p.out);
      expect(ended.notJson).toEqual([]);
      expect(result).toMatchObject({
        runId: p.runId,
        attempt: 1,
        outcome: "succeeded",
        diagnostic: null,
      });
      expect(ended.code).toBe(0);
      const output = result.output as {
        files: { path: string; hash: string; size: number }[];
      };
      expect(output.files.map((f) => f.path)).toEqual([
        "images/flow.txt",
        "outcome.json",
        "probe.json",
        "pull-request.json",
        "spec.md",
      ]);
      for (const f of output.files)
        expect(stored(p, f.hash).byteLength).toBe(f.size);
      // output/fields.json, which the script also writes, is ignored.
      expect(Object.keys(output)).toEqual(["files"]);
      // The outcome file passes untouched (spec 015, FR-020).
      const outcomeFile = output.files.find((f) => f.path === "outcome.json");
      expect(new TextDecoder().decode(stored(p, outcomeFile?.hash ?? ""))).toBe(
        '{"outcome":"done","reason":"edited one file"}\n',
      );
      // PoC-04's probe, written from inside the session.
      const probeFile = output.files.find((f) => f.path === "probe.json");
      const probe = JSON.parse(
        new TextDecoder().decode(stored(p, probeFile?.hash ?? "")),
      );
      expect(probe.libraryHash).toBe(
        sha256Hex(
          inputs["library/589d7b1a-8f06-4a77-89d5-680319a094c8/reference.png"],
        ),
      );
      expect(probe.writable).toEqual({
        versions: false,
        workspace: false,
        input: false,
        secrets: false,
        root: false,
        etc: false,
        output: true,
        tmp: true,
        home: true,
        repos: true,
        reposParent: false,
      });
      // No Git metadata and no token reach the container (spec 015, CI-003).
      expect(probe.gitEntries).toBe(0);
      expect(probe.tokenFound).toBe(false);
      expect(probe.workspaceEnvReadable).toBe(false);
      expect(probe.user).toBe(`${currentUser.uid}:${currentUser.gid}`);
      expect(probe.credentialsReadable).toEqual({
        openrouter: true,
        opencodeGo: true,
      });
      expect(probe.capEff).toBe("0000000000000000");
      expect(probe.noNewPrivs).toBe("1");
      expect(probe.limits.memory).toBe(String(1024 * 1024 * 1024));
      expect(probe.limits.pids).toBe("256");
      // The branch on the remote: the base plus one commit with the edit.
      const head = testGit([
        `--git-dir=${c.remote}`,
        "rev-parse",
        `refs/heads/${c.branch}`,
      ]).trim();
      expect(
        testGit([
          `--git-dir=${c.remote}`,
          "rev-list",
          "--parents",
          "-n",
          "1",
          head,
        ])
          .trim()
          .split(" "),
      ).toEqual([head, c.baseHead]);
      expect(
        testGit([`--git-dir=${c.remote}`, "show", `${head}:edited.txt`]),
      ).toBe("edited by the session\n");
      expect(
        testGit([
          `--git-dir=${c.remote}`,
          "rev-parse",
          "refs/heads/main",
        ]).trim(),
      ).toBe(c.baseHead);
      // The pull request, through the code host with the token.
      expect(c.standIn.pulls("acme", "shop")).toEqual([
        { number: 1, head: c.branch, base: "main" },
      ]);
      // Its title is the request's, its description the session's summary,
      // the links, the session's checks and the footer (spec 110).
      expect(c.standIn.text("acme", "shop", 1)).toEqual({
        title: "feat: Edit the shop",
        body: [
          "## Summary",
          "",
          "Adds `edited.txt` to the web service.",
          "",
          "## Approved work",
          "",
          "- [Artifact art-1](https://studio.example/#/artifacts/art-1)",
          "",
          "## Checks",
          "",
          "- sh edit-repos.sh: exit 0",
          "",
          "---",
          "",
          "Execution run exec-1, step implement, attempt 1.",
        ].join("\n"),
      });
      for (const r of c.standIn.requests())
        expect(r.authorization).toBe(`Bearer ${e2eToken}`);
      expect(result.code).toEqual({
        branch: c.branch,
        repositories: [
          {
            service: "web",
            startCommit: c.baseHead,
            endCommit: head,
            pushed: true,
            pullRequest: {
              number: 1,
              url: "https://github.example/acme/shop/pull/1",
            },
          },
        ],
      });
      // Evidence and usage.
      const evidence = evidenceOf(p, result);
      expect(evidence?.sessions).toHaveLength(1);
      expect(evidence?.sessions[0]).toMatchObject({
        parentId: null,
        model: mainModel,
      });
      expect(evidence?.unreadable).toEqual([]);
      const usage = result.usage as {
        inputTokens: number;
        outputTokens: number;
      } | null;
      // One readable session that answered: its usage must be there.
      expect(usage).not.toBeNull();
      expect(usage).toEqual(evidence?.sessions[0]?.usage ?? null);
      expect(usage?.inputTokens).toBeGreaterThan(0);
      expect(usage?.outputTokens).toBeGreaterThan(0);
      // Events: every phase, the repositories, then kept and finished; none holds the token.
      const types = ended.events.map((e) => e.type);
      expect(types).toEqual([
        "run.validated",
        "run.waiting-for-place",
        "run.place-taken",
        "run.prepared",
        "run.repositories-prepared",
        "run.container-started",
        "run.instructions-sent",
        "run.evidence-stored",
        "run.container-removed",
        "run.output-collected",
        "run.repository-pushed",
        "run.pull-request-ready",
        "run.kept",
        "run.finished",
      ]);
      expect(ended.stdout).not.toContain(e2eToken);
      expect(ended.stderr).not.toContain(e2eToken);
      expect(readFileSync(p.out, "utf8")).not.toContain(e2eToken);
      for (const e of ended.events) {
        expect(e.runId).toBe(p.runId);
        expect(e.attempt).toBe(1);
      }
      // The kept folder, printed on standard error: the working tree with no
      // .git, the Git data beside it.
      const kept = join(p.runs, `${p.runId}-1`);
      expect(ended.stderr).toContain(`the run folder is kept at ${kept}`);
      expect(
        readFileSync(
          join(kept, "versions", "brief", "images", "flow.txt"),
          "utf8",
        ),
      ).toBe(inputs["images/flow.txt"]);
      expect(
        new Uint8Array(
          readFileSync(
            join(
              kept,
              "versions",
              "brief",
              "library",
              "589d7b1a-8f06-4a77-89d5-680319a094c8",
              "reference.png",
            ),
          ),
        ),
      ).toEqual(
        inputs["library/589d7b1a-8f06-4a77-89d5-680319a094c8/reference.png"],
      );
      expect(readJson(join(kept, "input", "input.json"))).toEqual({
        comment: "Keep the first release small.",
      });
      expect(readdirSync(join(kept, "repos", "web")).toSorted()).toEqual([
        "README.md",
        "edited.txt",
      ]);
      expect(existsSync(join(kept, "git", "web", "HEAD"))).toBe(true);
      expect(containerListed(p.container)).toBe(false);
      rmSync(kept, { recursive: true, force: true });
      expect(runFoldersLeft(p.runs)).toEqual([]);
    } finally {
      await c.standIn.stop();
      rmSync(p.root, { recursive: true, force: true });
    }
  }, 240_000);

  test("the fallback run: the scripted provider refuses its credential, and the same session finishes on the fallback (spec 018, SC-006)", async () => {
    const p = prepare("fallback", {
      session: {
        instructions:
          "Run `sh /run/workspace/scripts/write-output.sh` with the bash tool in one call, then reply done.",
        model: "synthetic/refused",
        thinking: "low",
        fallback: { model: mainModel },
      },
    });
    try {
      const ended = await run(runArgs(p));
      const result = readJson(p.out);
      expect(ended.notJson).toEqual([]);
      expect(result).toMatchObject({
        outcome: "succeeded",
        diagnostic: null,
        attempt: 1,
        ran: {
          model: mainModel,
          thinking: null,
          fallback: "credential-refused",
        },
      });
      expect(ended.code).toBe(0);
      const output = result.output as { files: { path: string }[] };
      expect(output.files.map((f) => f.path)).toContain("spec.md");
      const switched = ended.events.filter(
        (e) => e.type === "run.model-fallback",
      );
      expect(switched).toEqual([
        expect.objectContaining({
          from: { model: "synthetic/refused", thinking: "low" },
          to: { model: mainModel, thinking: null },
          reason: "credential-refused",
          error: expect.objectContaining({
            type: "provider.auth",
            status: 401,
          }),
        }),
      ]);
      const types = ended.events.map((e) => e.type);
      expect(types.indexOf("run.instructions-sent")).toBeLessThan(
        types.indexOf("run.model-fallback"),
      );
      // One session: the refused call and the fallback's answers in it.
      const evidence = evidenceOf(p, result);
      expect(evidence?.sessions).toHaveLength(1);
      expect(evidence?.sessions[0]?.model).toBe(mainModel);
      const models = (
        (evidence?.sessions[0]?.messages ?? []) as {
          type?: string;
          model?: { providerID: string; id: string };
        }[]
      )
        .filter((m) => m.type === "assistant")
        .map((m) => `${m.model?.providerID}/${m.model?.id}`);
      expect(models[0]).toBe("synthetic/refused");
      expect(models.slice(1).length).toBeGreaterThan(0);
      expect(new Set(models.slice(1))).toEqual(new Set([mainModel]));
      expect(containerListed(p.container)).toBe(false);
      expect(runFoldersLeft(p.runs)).toEqual([]);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  }, 240_000);

  test("the link run: output-invalid, nothing stored from the link's target", async () => {
    const p = prepare("link", { session: { skill: "link" } });
    try {
      const ended = await run(runArgs(p));
      const result = readJson(p.out);
      expect(ended.code).toBe(1);
      expect(result).toMatchObject({
        outcome: "failed",
        diagnostic: "output-invalid",
        output: null,
      });
      const target = sha256Hex(
        readFileSync(join(fixtureWorkspace, "opencode.json")),
      );
      const names = readdirSync(join(p.store, "sha256"));
      expect(names).not.toContain(target);
      // The two inputs and the evidence, nothing from the output.
      expect(names).toHaveLength(Object.keys(inputs).length + 1);
      expect(containerListed(p.container)).toBe(false);
      expect(runFoldersLeft(p.runs)).toEqual([]);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  }, 240_000);

  test("the memory run: out-of-memory", async () => {
    const p = prepare("memory", { session: { skill: "eat-memory" } });
    try {
      const ended = await run(runArgs(p));
      const result = readJson(p.out);
      expect(ended.code).toBe(1);
      expect(result).toMatchObject({
        outcome: "failed",
        diagnostic: "out-of-memory",
        output: null,
      });
      expect(containerListed(p.container)).toBe(false);
      expect(runFoldersLeft(p.runs)).toEqual([]);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  }, 240_000);

  test("the container killed mid-run: container-failed", async () => {
    const p = prepare("killed", { session: { skill: "wait" } });
    try {
      const started = start(runArgs(p));
      await started.event("run.instructions-sent");
      expect(spawnSync("docker", ["kill", p.container]).status).toBe(0);
      const ended = await started.ended;
      const result = readJson(p.out);
      expect(ended.code).toBe(1);
      expect(result).toMatchObject({
        outcome: "failed",
        diagnostic: "container-failed",
        output: null,
        evidence: null,
      });
      expect(ended.events.map((e) => e.type)).toContain(
        "run.container-started",
      );
      expect(containerListed(p.container)).toBe(false);
      expect(runFoldersLeft(p.runs)).toEqual([]);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  }, 240_000);

  test("the permission run: the request is refused and recorded, and the run ends", async () => {
    const p = prepare("permission", { session: { skill: "ask" } });
    try {
      const ended = await run(runArgs(p));
      const result = readJson(p.out);
      const refusals = ended.events.filter(
        (e) => e.type === "run.permission-refused",
      );
      expect(refusals.length).toBeGreaterThanOrEqual(1);
      expect(refusals[0]).toMatchObject({
        kind: "permission",
        refused: true,
      });
      expect(result).toMatchObject({ outcome: "succeeded", diagnostic: null });
      expect(ended.code).toBe(0);
      expect(containerListed(p.container)).toBe(false);
      expect(runFoldersLeft(p.runs)).toEqual([]);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  }, 240_000);

  test("the timeout run with two children running: timeout, no output, result within the stop grace plus 15 seconds", async () => {
    const timeoutSeconds = 90;
    const p = prepare("timeout", {
      session: { skill: "orchestrate-wait", timeoutSeconds },
    });
    try {
      const ended = await run(runArgs(p));
      const result = readJson(p.out);
      expect(ended.code).toBe(1);
      expect(result).toMatchObject({
        outcome: "failed",
        diagnostic: "timeout",
        output: null,
      });
      expect(result.durationMs as number).toBeGreaterThanOrEqual(
        timeoutSeconds * 1000,
      );
      expect(result.durationMs as number).toBeLessThanOrEqual(
        (timeoutSeconds + 10 + 15) * 1000,
      );
      const types = ended.events.map((e) => e.type);
      expect(types).toContain("run.stopping");
      expect(types).not.toContain("run.output-collected");
      // Both children were running when it stopped.
      expect(evidenceOf(p, result)?.sessions).toHaveLength(3);
      expect(containerListed(p.container)).toBe(false);
      expect(runFoldersLeft(p.runs)).toEqual([]);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  }, 300_000);

  test("the termination signal run with two children running: cancelled; SIGINT twice to the process group during the stop changes nothing", async () => {
    const p = prepare("signal", {
      session: { skill: "orchestrate-wait", timeoutSeconds: 600 },
    });
    try {
      const started = start(runArgs(p));
      await started.event("run.instructions-sent");
      // Wait until both children run wait.sh, seen in the container's processes.
      const deadline = Date.now() + 150_000;
      let sleeping = 0;
      while (sleeping < 2 && Date.now() < deadline) {
        await Bun.sleep(1000);
        const top = String(spawnSync("docker", ["top", p.container]).stdout);
        sleeping = top.split("\n").filter((l) => /wait\.sh 600/.test(l)).length;
      }
      expect(sleeping).toBe(2);
      const signalled = Date.now();
      started.child.kill("SIGTERM");
      await started.event("run.stopping");
      const pid = started.child.pid ?? 0;
      process.kill(-pid, "SIGINT");
      process.kill(-pid, "SIGINT");
      const ended = await started.ended;
      const result = readJson(p.out);
      expect(Date.now() - signalled).toBeLessThanOrEqual((10 + 15) * 1000);
      expect(ended.code).toBe(1);
      expect(result).toMatchObject({
        outcome: "interrupted",
        diagnostic: "cancelled",
        output: null,
      });
      expect(ended.events.map((e) => e.type)).toContain(
        "run.container-removed",
      );
      expect(evidenceOf(p, result)?.sessions).toHaveLength(3);
      expect(containerListed(p.container)).toBe(false);
      expect(runFoldersLeft(p.runs)).toEqual([]);
    } finally {
      rmSync(p.root, { recursive: true, force: true });
    }
  }, 300_000);

  test("three commands with a limit of two: never more than two containers, all three results written", async () => {
    const shared = join(file.folder(), "limit-runs");
    const runs = ["one", "two", "three"].map((label) =>
      prepare(`limit-${label}`, {
        runs: shared,
        config: { runsAtOnce: 2 },
        session: { skill: "wait-short" },
      }),
    );
    try {
      const started = runs.map((p) => start(runArgs(p)));
      let done = false;
      const all = Promise.all(started.map((s) => s.ended)).then((e) => {
        done = true;
        return e;
      });
      let most = 0;
      while (!done) {
        most = Math.max(most, runnerContainers().length);
        await Bun.sleep(500);
      }
      const ended = await all;
      for (const [i, p] of runs.entries()) {
        const result = readJson(p.out);
        expect(result).toMatchObject({ outcome: "succeeded" });
        // No run sees another's output: each lists only its own, none here.
        expect((result.output as { files: unknown[] }).files).toEqual([]);
        expect(ended[i]?.code).toBe(0);
      }
      expect(most).toBeGreaterThan(0);
      expect(most).toBeLessThanOrEqual(2);
      expect(runFoldersLeft(shared)).toEqual([]);
    } finally {
      for (const p of runs) rmSync(p.root, { recursive: true, force: true });
      rmSync(shared, { recursive: true, force: true });
    }
  }, 420_000);
});
