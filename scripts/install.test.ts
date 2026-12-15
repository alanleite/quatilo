import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readlink,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve(import.meta.dir, "../install.sh");
const shells = ["/bin/sh", Bun.which("dash")].filter((shell) => shell !== null);
const repository = "alanleite/quatilo";
const platforms = ["linux-x64", "linux-arm64", "darwin-arm64"];
const releases = (
  [
    {
      tag: `release-${"a".repeat(40)}`,
      prerelease: false,
      created: "01:00",
      index: 10,
    },
    {
      tag: `release-${"b".repeat(40)}`,
      prerelease: true,
      created: "05:00",
      index: 20,
    },
    {
      tag: "v0.9.0",
      commit: "c".repeat(40),
      prerelease: false,
      created: "03:00",
      index: 30,
    },
    {
      tag: "v0.10.0",
      commit: "d".repeat(40),
      prerelease: false,
      created: "02:00",
      index: 40,
    },
    {
      tag: "v0.11.0",
      commit: "e".repeat(40),
      prerelease: true,
      created: "04:00",
      index: 50,
    },
  ] as {
    tag: string;
    commit?: string;
    prerelease: boolean;
    created: string;
    index: number;
  }[]
).map((release) => ({
  ...release,
  commit: release.commit ?? release.tag.slice("release-".length),
}));
const release = (tag: string) => {
  const found = releases.find((entry) => entry.tag === tag);
  if (!found) throw new Error(`no fixture release ${tag}`);
  return found;
};

const fakeCurl = `#!/bin/sh
set -eu
while [ "$#" -gt 1 ]; do
  case "$1" in
    -o) output=$2; shift ;;
    -H) case "$2" in @*) cat "\${2#@}" >>"$FIXTURE/requests";; esac; shift ;;
  esac
  shift
done
url=\${1#https://api.github.com/repos/alanleite/quatilo/releases}
printf '%s\\n' "$url" >>"$FIXTURE/requests"
case "$url" in
  /tags/*) cp "$FIXTURE/tag-\${url##*/}" "$output" ;;
  '?per_page=100&page=1') cp "$FIXTURE/list" "$output" ;;
  /assets/*) cp "$FIXTURE/\${url##*/}" "$output" ;;
  *) exit 1 ;;
esac
`;

const fakeGh = `#!/bin/sh
printf 'gh' >>"$FIXTURE/events"
for arg do
  printf '|%s' "\${arg##*/quatilo-install.????????/}" >>"$FIXTURE/events"
done
printf '\\n' >>"$FIXTURE/events"
[ "$4" = --bundle ] && [ "$(cat "$5")" = "offline evidence" ] || exit 1
[ "$GH_FAIL" != "\${3##*/}" ]
`;

const fakeQuatilo = `#!/bin/sh
set -eu
test -z "\${GH_TOKEN:-}\${GITHUB_TOKEN:-}"
printf 'quatilo|%s\\n' "$*" >>"$FIXTURE/events"
case "$1" in
  init) mkdir -p "$2/workspace" "$2/credentials" ;;
  install) test "$2" = --data; mkdir -p "$3/current"; cp "$0" "$3/current/quatilo" ;;
  *) exit 2 ;;
esac
`;

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function fixture(root: string) {
  const bin = join(root, "bin");
  const home = join(root, "home");
  const tmp = join(root, "tmp");
  const data = join(home, "quatilo");
  const link = join(home, ".local/bin/quatilo");
  for (const folder of [bin, home, tmp]) await mkdir(folder);
  for (const tool of [
    "jq",
    "tar",
    "gzip",
    "mktemp",
    "chmod",
    "rm",
    "mkdir",
    "ln",
    "readlink",
    "cp",
    "cat",
  ]) {
    const host = Bun.which(tool);
    if (!host) throw new Error(`installer tests require ${tool}`);
    await symlink(host, join(bin, tool));
  }
  const hashTool = Bun.which("sha256sum") ?? Bun.which("shasum");
  if (!hashTool) throw new Error("installer tests require a SHA-256 tool");
  await symlink(hashTool, join(bin, hashTool.split("/").at(-1) ?? ""));
  for (const [name, contents] of Object.entries({
    curl: fakeCurl,
    gh: fakeGh,
    docker: '#!/bin/sh\n[ "$DOCKER_DOWN" != 1 ]\n',
    uname:
      '#!/bin/sh\ncase "$1" in -s) printf \'%s\\n\' "$FAKE_OS";; -m) printf \'%s\\n\' "$FAKE_CPU";; esac\n',
    getconf: "#!/bin/sh\nprintf 'glibc 2.36\\n'\n",
  })) {
    await writeFile(join(bin, name), contents, { mode: 0o700 });
  }
  await writeFile(join(root, "events"), "");
  await writeFile(join(root, "requests"), "");
  const bundle = await new Bun.Archive(
    { quatilo: fakeQuatilo },
    { compress: "gzip" },
  ).bytes();
  const digest = `sha256:${new Bun.CryptoHasher("sha256").update(bundle).digest("hex")}`;
  await writeFile(join(root, "3"), "offline evidence");
  const listing = [];
  for (const [position, entry] of releases.entries()) {
    const assets = [
      { name: "release.json", id: entry.index, state: "uploaded" },
      { name: "release.evidence", id: 3, state: "uploaded" },
    ];
    const bundles = Object.fromEntries(
      platforms.map((platform) => [
        platform,
        { archive: `quatilo-${platform}.tar.gz`, digest },
      ]),
    );
    for (const [offset, platform] of platforms.entries()) {
      const id = entry.index + offset + 1;
      assets.push({ name: bundles[platform].archive, id, state: "uploaded" });
      await writeFile(join(root, `${id}`), bundle);
    }
    const listed = {
      id: 100 + position,
      tag_name: entry.tag,
      draft: false,
      prerelease: entry.prerelease,
      published_at: "2026-12-15T06:00:00Z",
      created_at: `2026-12-15T${entry.created}:00Z`,
      assets,
    };
    listing.push(listed);
    await writeFile(join(root, `tag-${entry.tag}`), JSON.stringify(listed));
    await writeFile(
      join(root, `${entry.index}`),
      JSON.stringify({
        ...(entry.tag.startsWith("v") ? { version: entry.tag } : {}),
        commit: entry.commit,
        bundles,
      }),
    );
  }
  await writeFile(join(root, "list"), JSON.stringify(listing));
  return { root, home, tmp, bin, data, link };
}

function scenario(
  name: string,
  fn: (f: Fixture, shell: string) => Promise<void>,
) {
  for (const shell of shells) {
    test(`${shell}: ${name}`, async () => {
      const root = await mkdtemp(join(tmpdir(), "quatilo-install-test-"));
      try {
        await fn(await fixture(root), shell);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  }
}

async function run(
  f: Fixture,
  shell: string,
  env = {},
  args: string[] = [],
  piped = false,
) {
  const child = Bun.spawn(
    piped ? [shell, "-s", "--", ...args] : [shell, script, ...args],
    {
      env: {
        HOME: f.home,
        PATH: f.bin,
        TMPDIR: f.tmp,
        FIXTURE: f.root,
        FAKE_OS: "Linux",
        FAKE_CPU: "x86_64",
        GH_FAIL: "",
        DOCKER_DOWN: "",
        ...env,
      },
      stdin: piped ? Bun.file(script) : "ignore",
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [code, output, errors, requests, events] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited.then(() => Bun.file(join(f.root, "requests")).text()),
    child.exited.then(() => Bun.file(join(f.root, "events")).text()),
  ]);
  expect(Array.from(new Bun.Glob("*").scanSync(f.tmp))).toEqual([]);
  return { code, output, errors, requests, events };
}

const policy = (tag: string) => {
  const { commit } = release(tag);
  const ref = tag.startsWith("v") ? `refs/tags/${tag}` : "refs/heads/main";
  return `|--bundle|release-evidence.jsonl|--hostname|github.com|--repo|${repository}|--signer-workflow|${repository}/.github/workflows/release.yml|--source-ref|${ref}|--source-digest|${commit}|--signer-digest|${commit}|--deny-self-hosted-runners`;
};

scenario(
  "piped install takes the highest stable version, skips pre-releases and checks both attestations",
  async (f, shell) => {
    const result = await run(
      f,
      shell,
      {},
      ["--no-studio-web", "--channel", "stable", "--port", "4319"],
      true,
    );
    expect(result).toMatchObject({ code: 0 });
    expect(result.events.trimEnd().split("\n")).toEqual([
      `gh|attestation|verify|release.json${policy("v0.10.0")}`,
      `gh|attestation|verify|quatilo-linux-x64.tar.gz${policy("v0.10.0")}`,
      `quatilo|init ${f.data}`,
      `quatilo|install --data ${f.data}/install --workspace ${f.data}/workspace --credentials ${f.data}/credentials --no-studio-web --port 4319`,
    ]);
    expect(result.requests).not.toContain("Authorization");
    expect(result.requests).toContain("/assets/41");
    expect(result.errors).toContain("not on PATH");
    expect(await readlink(f.link)).toBe(`${f.data}/install/current/quatilo`);
  },
);

scenario(
  "the test channel takes the newest build of main, pre-release or not",
  async (f, shell) => {
    const result = await run(f, shell, {}, ["--channel=test"]);
    expect(result.code).toBe(0);
    const tag = `release-${"b".repeat(40)}`;
    expect(result.events).toContain(
      `gh|attestation|verify|quatilo-linux-x64.tar.gz${policy(tag)}`,
    );
    expect(result.requests).toContain("/assets/21");
    expect(result.events).toContain(
      `quatilo|install --data ${f.data}/install --workspace ${f.data}/workspace --credentials ${f.data}/credentials\n`,
    );
  },
);

scenario(
  "an exact version is fetched by tag, with the token on every GitHub request",
  async (f, shell) => {
    const tag = `release-${"a".repeat(40)}`;
    const result = await run(
      f,
      shell,
      { GITHUB_TOKEN: "fixture_token", FAKE_CPU: "aarch64" },
      ["--version", tag],
    );
    expect(result.code).toBe(0);
    expect(result.requests.trim().split("\n")).toEqual([
      "Authorization: Bearer fixture_token",
      `/tags/${tag}`,
      "Authorization: Bearer fixture_token",
      "/assets/3",
      "Authorization: Bearer fixture_token",
      "/assets/10",
      "Authorization: Bearer fixture_token",
      "/assets/12",
    ]);
    expect(result.events).toContain(
      `gh|attestation|verify|release.json${policy(tag)}`,
    );
    const stable = await run(
      f,
      shell,
      { QUATILO_ROOT: join(f.home, "second") },
      ["--version=v0.9.0"],
    );
    expect(stable.code).toBe(0);
    expect(stable.events).toContain(
      `gh|attestation|verify|release.json${policy("v0.9.0")}`,
    );
  },
);

scenario(
  "refuses a pre-release stable tag and a release.json that names another version",
  async (f, shell) => {
    expect(await run(f, shell, {}, ["--version", "v0.11.0"])).toMatchObject({
      code: 1,
      errors: expect.stringContaining("not a published release"),
      events: "",
    });
    const path = join(f.root, "30");
    const index = await Bun.file(path).json();
    await writeFile(path, JSON.stringify({ ...index, version: "v0.8.0" }));
    expect(await run(f, shell, {}, ["--version", "v0.9.0"])).toMatchObject({
      code: 1,
      errors: expect.stringContaining("does not identify v0.9.0"),
      events: "",
    });
  },
);

scenario(
  "without a stable version the default refuses and names the test channel",
  async (f, shell) => {
    const path = join(f.root, "list");
    const listing = await Bun.file(path).json();
    await writeFile(
      path,
      JSON.stringify(
        listing.filter(({ tag_name }: { tag_name: string }) =>
          tag_name.startsWith("release-"),
        ),
      ),
    );
    expect(await run(f, shell)).toMatchObject({
      code: 1,
      errors: expect.stringContaining("--channel test"),
      events: "",
    });
  },
);

scenario("refuses invalid channel and version options", async (f, shell) => {
  for (const [args, diagnostic] of [
    [["--channel", "beta"], "stable or test"],
    [["--channel", "test", "--version", "v0.9.0"], "exclude each other"],
    [["--version", "v1"], "vMAJOR.MINOR.PATCH"],
    [["--version", "v01.2.3"], "vMAJOR.MINOR.PATCH"],
    [["--version"], "needs a value"],
    [["--channel=test", "--channel=stable"], "given twice"],
  ] as const) {
    expect(await run(f, shell, {}, [...args])).toMatchObject({
      code: 1,
      errors: expect.stringContaining(diagnostic),
      requests: "",
      events: "",
    });
  }
});

scenario(
  "supports macOS arm64 and leaves existing workspace and command alone",
  async (f, shell) => {
    const root = join(f.home, "custom");
    await mkdir(join(root, "workspace"), { recursive: true });
    await mkdir(join(root, "credentials"));
    await mkdir(join(f.home, ".local/bin"), { recursive: true });
    await symlink("/absent/other/quatilo", f.link);
    const result = await run(f, shell, {
      FAKE_OS: "Darwin",
      FAKE_CPU: "arm64",
      QUATILO_ROOT: root,
    });
    expect(result.code).toBe(0);
    expect(result.requests).toContain("/assets/43");
    expect(result.events).not.toContain("quatilo|init");
    expect(result.events).toContain(`quatilo|install --data ${root}/install`);
    expect(await readlink(f.link)).toBe("/absent/other/quatilo");
  },
);

scenario(
  "refuses Intel Mac, native Windows, and unsupported Linux CPU",
  async (f, shell) => {
    for (const [FAKE_OS, FAKE_CPU, diagnostic] of [
      ["Darwin", "x86_64", "Intel is unsupported"],
      ["MINGW64_NT", "x86_64", "inside WSL2"],
      ["Linux", "riscv64", "unsupported"],
    ]) {
      expect(await run(f, shell, { FAKE_OS, FAKE_CPU })).toMatchObject({
        code: 1,
        errors: expect.stringContaining(diagnostic),
        requests: "",
        events: "",
      });
    }
  },
);

scenario(
  "refuses the wrong digest before executing the archive",
  async (f, shell) => {
    const path = join(f.root, "40");
    const index = await Bun.file(path).json();
    index.bundles["linux-x64"].digest = `sha256:${"0".repeat(64)}`;
    await writeFile(path, JSON.stringify(index));
    const result = await run(f, shell);
    expect(result).toMatchObject({
      code: 1,
      errors: expect.stringContaining("digest mismatch"),
    });
    expect(result.events).not.toMatch(/^quatilo\|/m);
  },
);

scenario("refuses when either attestation fails", async (f, shell) => {
  for (const file of ["release.json", "quatilo-linux-x64.tar.gz"]) {
    const result = await run(f, shell, { GH_FAIL: file });
    expect(result).toMatchObject({
      code: 1,
      errors: expect.stringContaining(`verification failed for ${file}`),
    });
    expect(result.events).not.toMatch(/^quatilo\|/m);
  }
});

scenario(
  "refuses a release without provenance and a host without gh",
  async (f, shell) => {
    const path = join(f.root, "list");
    const listing = await Bun.file(path).json();
    for (const entry of listing)
      if (entry.tag_name === "v0.10.0")
        entry.assets = entry.assets.filter(
          ({ name }: { name: string }) => name !== "release.evidence",
        );
    await writeFile(path, JSON.stringify(listing));
    expect(await run(f, shell)).toMatchObject({
      code: 1,
      errors: expect.stringContaining("release.evidence"),
      events: "",
    });
    await rm(join(f.bin, "gh"));
    const result = await run(f, shell);
    expect(result).toMatchObject({
      code: 1,
      errors: expect.stringContaining("Install the GitHub CLI"),
      events: "",
    });
  },
);

scenario(
  "an existing install recommends upgrade before doing anything",
  async (f, shell) => {
    await mkdir(join(f.data, "install"), { recursive: true });
    expect(await run(f, shell)).toMatchObject({
      code: 0,
      output: expect.stringContaining("quatilo upgrade"),
      requests: "",
      events: "",
    });
  },
);

scenario(
  "a partial root or unavailable Docker stops before downloads",
  async (f, shell) => {
    expect(await run(f, shell, { DOCKER_DOWN: "1" })).toMatchObject({
      code: 1,
      errors: expect.stringContaining("Install and start Docker"),
      requests: "",
    });
    await mkdir(join(f.data, "workspace"), { recursive: true });
    const marker = join(f.data, "workspace", "marker");
    await writeFile(marker, "untouched");
    expect(await run(f, shell)).toMatchObject({
      code: 1,
      errors: expect.stringContaining("partially initialized"),
      requests: "",
      events: "",
    });
    expect(await Bun.file(marker).text()).toBe("untouched");
  },
);
