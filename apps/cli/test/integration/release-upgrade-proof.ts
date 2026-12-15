import { chmod, cp, mkdir, mkdtemp, realpath, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { readRelease } from "@quatilo/release-schema";
import postgres from "postgres";
import { files } from "../../src/adapters/files";
import { readInstallationSettings } from "../../src/adapters/installation-settings";
import { createRunnerControl } from "../../src/adapters/runner-control";
import { runSupervisorCommand } from "../../src/adapters/supervisor";
import { containerName, databaseUrl } from "../../src/domain/state";
import {
  disposableParent,
  platform,
  removeInstallation,
  reservePorts,
  run,
  signIn,
} from "./installed-release-fixture";

async function verifiedArchive(
  folder: string,
  commit: string,
  target: NonNullable<typeof platform>,
) {
  const index = readRelease(
    await Bun.file(join(folder, "release.json")).json(),
  );
  if (index.kind !== "release" || index.value.commit !== commit)
    throw new Error(`release index does not identify ${commit}`);
  const { archive, digest } = index.value.bundles[target];
  const hash = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(join(folder, archive)).stream())
    hash.update(chunk);
  if (`sha256:${hash.digest("hex")}` !== digest)
    throw new Error(`archive does not match the release index for ${commit}`);
  return archive;
}

const [
  previousFolder,
  previousCommit,
  candidateFolder,
  candidateCommit,
  source,
  ...extra
] = process.argv.slice(2);
const firstRelease = previousCommit === "-";
if (
  !platform ||
  !previousFolder ||
  !candidateFolder ||
  !source ||
  extra.length ||
  (!firstRelease && !/^[0-9a-f]{40}$/.test(previousCommit ?? "")) ||
  !/^[0-9a-f]{40}$/.test(candidateCommit ?? "") ||
  previousCommit === candidateCommit
)
  throw new Error(
    "usage: bun release-upgrade-proof.ts <previous-bundle-dir> <previous-commit-or-dash> <candidate-bundle-dir> <candidate-commit> <workspace>",
  );

const initialFolder = firstRelease ? candidateFolder : previousFolder;
const initialCommit = firstRelease ? candidateCommit : previousCommit;
const initialArchive = await verifiedArchive(
  resolve(initialFolder),
  initialCommit,
  platform,
);
const candidateArchive = firstRelease
  ? null
  : await verifiedArchive(resolve(candidateFolder), candidateCommit, platform);
const indexOf = async (folder: string) => {
  const index = readRelease(
    await Bun.file(join(resolve(folder), "release.json")).json(),
  );
  return index.kind === "release" ? index.value : undefined;
};
// A CLI from before versioned releases cannot read a versioned index, and one
// from before Linux arm64 cannot read a three-platform index; the documented
// path upgrades it once with the candidate's CLI.
const previousIndex = firstRelease ? undefined : await indexOf(previousFolder);
const candidateIndexValue = await indexOf(candidateFolder);
const viaCandidate =
  candidateArchive !== null &&
  ((previousIndex?.version === undefined &&
    candidateIndexValue?.version !== undefined) ||
    (previousIndex?.bundles["linux-arm64"] === undefined &&
      candidateIndexValue?.bundles["linux-arm64"] !== undefined));
const initial = join(resolve(initialFolder), "quatilo");
await run(["tar", "-xf", initialArchive, "quatilo"], resolve(initialFolder));
await chmod(initial, 0o700);
if (viaCandidate && candidateArchive) {
  await run(
    ["tar", "-xf", candidateArchive, "quatilo"],
    resolve(candidateFolder),
  );
  await chmod(join(resolve(candidateFolder), "quatilo"), 0o700);
}
const root = await realpath(
  await mkdtemp(join(disposableParent(), "q-proof-")),
);
const data = join(root, "installation");
const workspace = join(root, "workspace");
const credentials = join(root, "credentials");
const current = join(data, "current");
const listeners = reservePorts();
const [studioPort, webPort, databasePort] = listeners.map(({ port }) =>
  String(port),
);
const activeIndex = () =>
  Bun.file(join(current, ".quatilo/release.json")).text();
try {
  await mkdir(credentials, { mode: 0o700 });
  await cp(resolve(source), workspace, {
    recursive: true,
    filter: (path) => !/^\.env(?:\.|$)/i.test(basename(path)),
  });
  for (const listener of listeners) listener.stop(true);
  await run(
    [
      initial,
      "install",
      "--data",
      data,
      "--workspace",
      workspace,
      "--credentials",
      credentials,
      "--port",
      studioPort,
      "--web-port",
      webPort,
      "--database-port",
      databasePort,
    ],
    root,
  );
  if (
    (await activeIndex()) !==
    (await Bun.file(join(initialFolder, "release.json")).text())
  )
    throw new Error("the initial release is not active");
  // The installation follows the repository that publishes these bundles,
  // as an operator records a moved repository.
  if (process.env.GITHUB_REPOSITORY)
    await run(
      [
        join(current, "quatilo"),
        "configure",
        "--data",
        data,
        "--release-repository",
        process.env.GITHUB_REPOSITORY,
      ],
      root,
    );
  // A predecessor's install may already create a first account, for the
  // first member; another member gets this one either way.
  await run(
    [join(current, "quatilo"), "user", "add", "bea", "--data", data],
    root,
    "synthetic-password\n",
  );
  await signIn(studioPort, "bea");
  const settings = join(data, "installation.json");
  const previousSettings = await Bun.file(settings).text();
  if (!firstRelease)
    try {
      await run(
        [
          viaCandidate
            ? join(resolve(candidateFolder), "quatilo")
            : join(current, "quatilo"),
          "upgrade",
          "--data",
          data,
          "--from",
          resolve(candidateFolder),
        ],
        root,
      );
    } catch (error) {
      if (
        (await activeIndex()) ===
          (await Bun.file(join(previousFolder, "release.json")).text()) &&
        (await Bun.file(settings).text()) === previousSettings
      ) {
        await signIn(studioPort, "bea");
        console.error(
          "Previous release retained its service settings and account",
        );
      }
      throw error;
    }
  if (
    (await activeIndex()) !==
    (await Bun.file(join(candidateFolder, "release.json")).text())
  )
    throw new Error("the candidate release is not active");
  if ((await Bun.file(settings).text()) !== previousSettings)
    throw new Error("the upgrade changed the installation service settings");
  const state = await files.readState(data);
  if (!state) throw new Error("the installation state is missing");
  const passwordFile = join(data, "postgres-password");
  const inspected = await runSupervisorCommand([
    "docker",
    "container",
    "inspect",
    containerName(state),
  ]);
  const processes = await runSupervisorCommand(["ps", "-axww", "-o", "args="]);
  if (
    (await stat(passwordFile)).mode % 0o1000 !== 0o600 ||
    (await Bun.file(passwordFile).text()) !== state.passwords.superuser ||
    inspected.code !== 0 ||
    !inspected.output.includes(
      "POSTGRES_PASSWORD_FILE=/run/secrets/postgres-password",
    ) ||
    inspected.output.includes(state.passwords.superuser) ||
    processes.code !== 0 ||
    processes.output.includes(state.passwords.superuser)
  )
    throw new Error(
      "the PostgreSQL superuser password is not only in its private file",
    );
  await signIn(studioPort, "bea");
  const candidateIndex = readRelease(
    await Bun.file(join(resolve(candidateFolder), "release.json")).json(),
  );
  if (candidateIndex.kind !== "release")
    throw new Error("the candidate release index is invalid");
  const label =
    candidateIndex.value.version ?? `release-${candidateIndex.value.commit}`;
  const version = Bun.spawn([join(current, "quatilo"), "--version"], {
    cwd: root,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
  });
  const printed = await new Response(version.stdout).text();
  if ((await version.exited) !== 0)
    throw new Error("the installed CLI cannot print its version");
  if (!printed.includes(`quatilo ${label} (commit ${candidateCommit},`))
    throw new Error(`the installed CLI does not report ${label}: ${printed}`);
  const web = await fetch(`http://127.0.0.1:${webPort}/`, {
    signal: AbortSignal.timeout(5_000),
  });
  await web.body?.cancel();
  if (!web.ok || !(await createRunnerControl().pid(join(data, "r.sock"))))
    throw new Error(
      "Studio web or the Runner is unhealthy after installation or upgrade",
    );
  const installed = await readInstallationSettings(data);
  if (installed?.services.some(({ program }) => program === "dashboard")) {
    const dashboard = installed.healthUrls.find(
      (url) => new URL(url).port !== webPort,
    );
    const state = await files.readState(data);
    if (!dashboard || !state)
      throw new Error("dashboard installation state is missing");
    const board = await fetch(new URL("/api/board", dashboard), {
      signal: AbortSignal.timeout(5_000),
    });
    const result = (await board.json()) as { db?: { ok?: boolean } };
    if (!board.ok || result.db?.ok !== true)
      throw new Error("the dashboard cannot read the upgraded database");
    const sql = postgres(databaseUrl(state, "superuser"), { max: 1 });
    try {
      const [reader] = await sql`select count(*)::int as sessions
        from pg_stat_activity
        where application_name = 'quatilo-dashboard' and usename = 'quatilo_dashboard'`;
      if (!reader?.sessions)
        throw new Error(
          "the upgraded dashboard does not use its read-only database role",
        );
    } finally {
      await sql.end({ timeout: 5 });
    }
  }
  console.log(
    `Verified ${platform} ${firstRelease ? `install ${candidateCommit}` : `upgrade ${previousCommit} -> ${candidateCommit}${viaCandidate ? " with the candidate's CLI" : ""}`}: services healthy and Studio account signs in`,
  );
} finally {
  for (const listener of listeners) listener.stop(true);
  await removeInstallation(root, data);
}
