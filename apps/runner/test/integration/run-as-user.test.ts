// The Runner on Linux (spec 005, US5, FR-029, SC-008; research R10): a
// container started with the Runner's own options runs as the user that runs
// the Runner, so the files a session writes are that user's and the Runner
// deletes its run folder with no error; and the session reads a credentials
// file of mode 600 owned by that user. No model is called. It runs in the
// full check on macOS and once on a Linux machine (linux-proof.md).
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createDiskRunFolders } from "../../src/adapters/disk-run-folders.ts";
import { createDockerContainers } from "../../src/adapters/docker-containers.ts";
import { systemClock } from "../../src/adapters/system-clock.ts";
import { runLayout } from "../../src/domain/layout.ts";
import {
  currentUser,
  testConfig,
  testOwner,
  testSpec,
  uniqueRunId,
} from "../fixtures/requests.ts";
import {
  fixtureWorkspace,
  integrationFile,
  realDockerCommand,
} from "./setup.ts";

const file = integrationFile("run-as-user", { credentials: false });

const exec = (container: string, script: string) =>
  spawnSync("docker", ["exec", container, "sh", "-c", script], {
    encoding: "utf8",
  });

test("the session runs as the Runner's user: its files are deletable and a mode-600 key is readable", async () => {
  const root = join(file.folder(), "case");
  const runs = join(root, "runs");
  const keys = join(root, "keys");
  const workspace = join(root, "workspace");
  mkdirSync(runs, { recursive: true });
  mkdirSync(keys, { recursive: true });
  cpSync(fixtureWorkspace, workspace, { recursive: true });
  writeFileSync(
    join(workspace, ".env"),
    `QUATILO_GITHUB_APP_ID=123\nQUATILO_GITHUB_INSTALLATION_ID=456\nQUATILO_GITHUB_PRIVATE_KEY_FILE=${join(root, "app.pem")}\nQUATILO_TEST_SENTINEL=app-token-sentinel\n`,
  );
  mkdirSync(join(workspace, "nested"), { recursive: true });
  writeFileSync(join(workspace, ".env.local"), "variant-secret-sentinel");
  writeFileSync(join(workspace, "nested", ".env"), "nested-secret-sentinel");
  linkSync(join(workspace, ".env.local"), join(workspace, "variant-alias"));
  linkSync(join(workspace, "nested", ".env"), join(workspace, "nested-alias"));
  symlinkSync(".env.local", join(workspace, "variant-symlink"));
  writeFileSync(join(root, "app.pem"), "app-private-key-sentinel\n");
  const workspaceLink = join(root, "workspace-link");
  symlinkSync(workspace, workspaceLink);
  chmodSync(keys, 0o700);
  writeFileSync(join(keys, "opencode-go"), "not-a-real-key\n");
  chmodSync(join(keys, "opencode-go"), 0o600);
  const folders = createDiskRunFolders({
    runsFolder: runs,
    runsAtOnce: 1,
    clock: systemClock,
    owner: testOwner(),
  });
  const containers = createDockerContainers(realDockerCommand);
  const runId = uniqueRunId("user");
  const name = `${runId}-1`;
  const created = await folders.create(
    name,
    runLayout({ versions: [], input: null }),
    async () => ({ kind: "missing" }),
  );
  expect(created.kind).toBe("created");
  expect(await folders.copyWorkspace(name, workspaceLink, keys)).toBe("copied");
  mkdirSync(join(folders.path(name), "repos", "web"), { recursive: true });
  writeFileSync(
    join(folders.path(name), "repos", "web", "source.txt"),
    "source\n",
  );
  writeFileSync(join(folders.path(name), "input", "repositories.json"), "{}");
  const spec = testSpec({
    runId,
    runFolder: folders.path(name),
    workspace: join(folders.path(name), "workspace"),
    config: testConfig({ runsFolder: runs, credentialsFolder: keys }),
    repositories: ["web"],
    repositoriesReadOnly: true,
  });

  try {
    const started = await containers.start(spec);
    expect(started.kind).toBe("started");
    const id = exec(spec.name, "id -u; id -g; echo $HOME");
    expect(id.stdout.trim().split("\n")).toEqual([
      String(currentUser.uid),
      String(currentUser.gid),
      "/tmp/home",
    ]);
    // OpenCode itself starts as that user, with HOME in tmpfs.
    expect(exec(spec.name, "opencode --version").stdout.trim()).toBe(
      "opencode v2.4.5",
    );
    const write = exec(
      spec.name,
      "mkdir -p /run/output/files/deep/er && echo a > /run/output/files/deep/er/a.txt && echo b > /run/output/files/b.txt && chmod 700 /run/output/files/deep && cat /run/secrets/ai-providers/opencode-go",
    );
    expect(write.status).toBe(0);
    expect(write.stdout.trim()).toBe("not-a-real-key");
    expect(exec(spec.name, "cat /run/repos/web/source.txt").stdout.trim()).toBe(
      "source",
    );
    expect(
      exec(spec.name, "echo changed > /run/repos/web/source.txt").status,
    ).not.toBe(0);
    expect(
      exec(
        spec.name,
        "test ! -e /run/workspace/.env && test ! -e /run/workspace/variant-alias && test ! -e /run/workspace/nested-alias && test ! -L /run/workspace/variant-symlink && test -f /run/workspace/opencode.json && if grep -R -q -e app-private-key-sentinel -e app-token-sentinel -e variant-secret-sentinel -e nested-secret-sentinel /run/workspace /run/input /run/output /run/secrets/ai-providers; then exit 1; else test $? -eq 1; fi",
      ).status,
    ).toBe(0);
    const owner = statSync(
      join(folders.path(name), "output", "files", "deep", "er", "a.txt"),
    );
    expect([owner.uid, owner.gid]).toEqual([currentUser.uid, currentUser.gid]);
  } finally {
    expect(await containers.remove(spec.name)).toBe("removed");
  }
  expect(await containers.list(spec.name)).toEqual([]);
  expect(await folders.remove(name)).toBe("removed");
  expect(existsSync(folders.path(name))).toBe(false);
  rmSync(root, { recursive: true, force: true });
});
