import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fingerprint,
  type Platform,
  releasePlatforms,
  releasePrograms,
  schemaFiles,
} from "@quatilo/release-schema";
import { releaseIndex } from "./release-index";
import {
  bunRuntimeDigests,
  runtimeNoticeFiles,
  runtimeSourcesAsset,
  runtimeSourcesTag,
} from "./release-notices";
import {
  githubPublisher,
  type Publisher,
  publishRelease,
  rehearsalPublisher,
  type Target,
} from "./release-publish";

const draftTarget: Target = {
  tag: `release-${"a".repeat(40)}`,
  commit: "a".repeat(40),
  prerelease: true,
};

const completeNotices = (platform: Platform) =>
  [
    "Third-party notices for the Quatilo release bundle",
    `Runtime input executable: ${bunRuntimeDigests[platform]}`,
    `Corresponding source: https://github.com/example/quatilo/releases/tag/${runtimeSourcesTag}, holds ${runtimeSourcesAsset}.`,
    ...runtimeNoticeFiles.map((file) => `${file}\nterms`),
    "component\n  [1] LICENSE",
    "[1]\nMIT License",
    "",
  ].join("\n\n");

async function bundle(
  platform: Platform,
  extra: Readonly<Record<string, string>>,
  version?: string,
) {
  const entries = {
    ...Object.fromEntries(
      [...releasePrograms, ...schemaFiles].map((name) => [name, name]),
    ),
    ...extra,
  };
  const archive = await new Bun.Archive(entries, { compress: "gzip" }).bytes();
  const manifest = {
    ...(version === undefined ? {} : { version }),
    platform,
    commit: "a".repeat(40),
    timestamp: "2026-12-11T12:00:00Z",
    schema: fingerprint(schemaFiles.map((file) => ({ file, text: file }))),
    files: Object.fromEntries(
      Object.entries(entries).map(([name, value]) => [
        name,
        `sha256:${new Bun.CryptoHasher("sha256").update(value).digest("hex")}`,
      ]),
    ),
  };
  return { manifest, archive };
}

async function fixture(
  version?: string,
  notices: (platform: Platform) => Record<string, string> = (platform) => ({
    LICENSE: "Apache License",
    THIRD_PARTY_NOTICES: completeNotices(platform),
  }),
) {
  const mac = await bundle("darwin-arm64", notices("darwin-arm64"), version);
  const linux = await bundle("linux-x64", notices("linux-x64"), version);
  const arm = await bundle("linux-arm64", notices("linux-arm64"), version);
  const index = new TextEncoder().encode(
    JSON.stringify(await releaseIndex(mac, linux, arm)),
  );
  const assets = new Map<string, string>();
  const calls: string[] = [];
  const targets: Target[] = [];
  let published = false;
  let exists = false;
  const sources = { published: true };
  const drafts: string[] = [];
  const publisher: Publisher = {
    async inspect(target) {
      targets.push(target);
      return exists
        ? {
            kind: published ? "published" : "draft",
            commit: "a".repeat(40),
            assets: Object.fromEntries(assets),
          }
        : { kind: "missing" };
    },
    async createDraft(_target, notes) {
      calls.push("draft");
      drafts.push(notes);
      exists = true;
      return true;
    },
    async upload(_tag, name, bytes) {
      calls.push(name);
      assets.set(
        name,
        `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`,
      );
      return true;
    },
    async publish() {
      calls.push("publish");
      published = true;
      return true;
    },
    async hasPublishedAsset(tag, asset) {
      return (
        sources.published &&
        tag === runtimeSourcesTag &&
        asset === runtimeSourcesAsset
      );
    },
  };
  return {
    publisher,
    calls,
    drafts,
    targets,
    assets,
    sources,
    input: {
      repository: "example/quatilo",
      index,
      evidence: new Uint8Array([42]),
      mac: mac.archive,
      linux: linux.archive,
      arm: arm.archive,
    },
    verify: async () => true,
  };
}

test("publishes only after all immutable assets are uploaded and verified", async () => {
  const h = await fixture();
  expect(await publishRelease(h.publisher, h.verify, h.input)).toEqual({
    kind: "published",
  });
  expect(h.calls).toEqual([
    "draft",
    "release.json",
    "release.evidence",
    "quatilo-darwin-arm64.tar.gz",
    "quatilo-linux-x64.tar.gz",
    "quatilo-linux-arm64.tar.gz",
    "publish",
  ]);
  expect(await publishRelease(h.publisher, h.verify, h.input)).toEqual({
    kind: "already-published",
  });
  expect(h.calls.filter((call) => call === "publish")).toHaveLength(1);
});

test("unverified evidence and existing conflicting assets never publish", async () => {
  const unverified = await fixture();
  expect(
    (
      await publishRelease(
        unverified.publisher,
        async () => false,
        unverified.input,
      )
    ).kind,
  ).toBe("refused");
  expect(unverified.calls).toEqual([]);
  const conflict = await fixture();
  await conflict.publisher.createDraft(draftTarget, "notes");
  conflict.assets.set("release.json", `sha256:${"0".repeat(64)}`);
  expect(
    (await publishRelease(conflict.publisher, conflict.verify, conflict.input))
      .kind,
  ).toBe("refused");
  expect(conflict.calls).toEqual(["draft"]);
});

test("a failed upload never makes a partial release discoverable", async () => {
  const h = await fixture();
  const publisher: Publisher = { ...h.publisher, upload: async () => false };
  expect((await publishRelease(publisher, h.verify, h.input)).kind).toBe(
    "failed",
  );
  expect(h.calls).toEqual(["draft"]);
});

test("a rerun resumes a matching draft without replacing its assets", async () => {
  const h = await fixture();
  await h.publisher.createDraft(draftTarget, "notes");
  await h.publisher.upload("release", "release.json", h.input.index);
  expect(await publishRelease(h.publisher, h.verify, h.input)).toEqual({
    kind: "published",
  });
  expect(h.calls.filter((call) => call === "release.json")).toHaveLength(1);
  expect(h.calls.at(-1)).toBe("publish");
});

test("changed archive bytes are refused before creating a draft", async () => {
  const h = await fixture();
  const mac = h.input.mac.slice();
  mac[0] ^= 1;
  expect(
    await publishRelease(h.publisher, h.verify, { ...h.input, mac }),
  ).toEqual({ kind: "refused" });
  expect(h.calls).toEqual([]);
});

test("private GitHub publication requires all three archives and index without a signature asset", async () => {
  const h = await fixture();
  expect(
    await publishRelease(h.publisher, undefined, {
      ...h.input,
      evidence: new Uint8Array(),
    }),
  ).toEqual({ kind: "published" });
  expect(h.calls).toEqual([
    "draft",
    "release.json",
    "quatilo-darwin-arm64.tar.gz",
    "quatilo-linux-x64.tar.gz",
    "quatilo-linux-arm64.tar.gz",
    "publish",
  ]);
});

test("an old two-platform index cannot be published as a new release", async () => {
  const h = await fixture();
  const old = JSON.parse(new TextDecoder().decode(h.input.index));
  delete old.bundles["linux-arm64"];
  const index = new TextEncoder().encode(JSON.stringify(old));
  expect(
    await publishRelease(h.publisher, h.verify, { ...h.input, index }),
  ).toEqual({ kind: "refused" });
  expect(h.calls).toEqual([]);
});

test("the GitHub adapter checks the tag before exposing a draft", async () => {
  const h = await fixture();
  const commit = "a".repeat(40);
  const tag = `release-${commit}`;
  const digest = (bytes: Uint8Array) =>
    `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;
  const assets = [
    {
      name: "release.json",
      digest: digest(h.input.index),
      size: h.input.index.length,
      id: 1,
      state: "uploaded",
    },
    ...releasePlatforms.map((platform) => ({
      name: `quatilo-${platform}.tar.gz`,
      digest: digest(
        h.input[
          platform === "darwin-arm64"
            ? "mac"
            : platform === "linux-x64"
              ? "linux"
              : "arm"
        ],
      ),
      state: "uploaded",
    })),
  ];
  let draft = true;
  let target = commit;
  let refs: object[] = [];
  const publisher = githubPublisher("example/quatilo", "", async (args) => {
    const endpoint = args.find((value) => value.startsWith("repos/")) ?? "";
    const output = endpoint.includes("/releases/assets/")
      ? new TextDecoder().decode(h.input.index)
      : JSON.stringify(
          endpoint.includes("/releases?")
            ? [
                [
                  {
                    id: 42,
                    draft,
                    prerelease: true,
                    tag_name: tag,
                    target_commitish: target,
                    assets,
                  },
                ],
              ]
            : endpoint.endsWith("/releases/42")
              ? {
                  id: 42,
                  draft,
                  prerelease: true,
                  tag_name: tag,
                  target_commitish: target,
                  assets,
                }
              : refs,
        );
    return { code: 0, output };
  });
  const testTarget = { tag, commit, prerelease: true };
  expect(await publisher.inspect(testTarget)).toMatchObject({
    kind: "draft",
    commit,
  });
  await expect(
    publisher.inspect({ ...testTarget, prerelease: false }),
  ).rejects.toThrow("invalid release metadata");
  refs = [
    {
      ref: `refs/tags/${tag}`,
      object: { type: "commit", sha: "b".repeat(40) },
    },
  ];
  await expect(publisher.inspect(testTarget)).rejects.toThrow(
    "unexpected commit",
  );
  draft = false;
  target = "main";
  refs = [{ ref: `refs/tags/${tag}`, object: { type: "commit", sha: commit } }];
  expect(await publisher.inspect(testTarget)).toMatchObject({
    kind: "published",
    commit,
  });
  assets[1].digest = `sha256:${"0".repeat(64)}`;
  await expect(publisher.inspect(testTarget)).rejects.toThrow(
    "differ from the index",
  );
});

test("a stale release collection does not block first-attempt publication", async () => {
  const h = await fixture();
  const temp = await mkdtemp(join(tmpdir(), "quatilo-publish-test-"));
  const commit = "a".repeat(40);
  const tag = `release-${commit}`;
  const endpoint = "repos/example/quatilo/releases";
  const release = {
    id: 42,
    tag_name: tag,
    target_commitish: commit,
    draft: true,
    prerelease: true,
    assets: [] as object[],
  };
  const reply = (value: unknown) => ({
    code: 0,
    output: JSON.stringify(value),
  });
  const uploaded: string[] = [];
  let listed = 0;
  try {
    const publisher = githubPublisher("example/quatilo", temp, async (args) => {
      if (args.includes(`${endpoint}/tags/${runtimeSourcesTag}`))
        return reply({
          tag_name: runtimeSourcesTag,
          draft: false,
          assets: [
            {
              name: runtimeSourcesAsset,
              state: "uploaded",
              digest: `sha256:${"c".repeat(64)}`,
            },
          ],
        });
      if (args.includes(`${endpoint}?per_page=100`)) {
        listed++;
        return reply([[]]);
      }
      if (args.includes(endpoint) && args.includes("POST"))
        return reply(release);
      if (args.includes(`${endpoint}/42`) && args.includes("PATCH")) {
        expect(uploaded).toHaveLength(4);
        expect(args).toContain("make_latest=false");
        release.draft = false;
        return reply(release);
      }
      if (args.includes(`${endpoint}/42`)) return reply(release);
      if (args.includes(`${endpoint}/assets/1`))
        return { code: 0, output: new TextDecoder().decode(h.input.index) };
      if (args.includes(`repos/example/quatilo/git/matching-refs/tags/${tag}`))
        return reply(
          release.draft
            ? []
            : [
                {
                  ref: `refs/tags/${tag}`,
                  object: { type: "commit", sha: commit },
                },
              ],
        );
      const upload = args.find((arg) =>
        arg.startsWith(
          `https://uploads.github.com/${endpoint}/42/assets?name=`,
        ),
      );
      if (!upload || !args.includes("POST"))
        throw new Error(`unexpected command: ${args}`);
      const name = new URL(upload).searchParams.get("name") ?? "";
      const bytes = await Bun.file(args[args.indexOf("--input") + 1]).bytes();
      uploaded.push(name);
      release.assets.push({
        name,
        id: uploaded.length,
        state: "uploaded",
        size: bytes.length,
        digest: `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`,
      });
      return reply({});
    });
    expect(
      await publishRelease(publisher, undefined, {
        ...h.input,
        evidence: new Uint8Array(),
      }),
    ).toEqual({ kind: "published" });
    expect(listed).toBe(1);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("a rebuild leaves an already verified release unchanged", async () => {
  const h = await fixture();
  expect((await publishRelease(h.publisher, h.verify, h.input)).kind).toBe(
    "published",
  );
  h.assets.set("release.json", `sha256:${"b".repeat(64)}`);
  expect((await publishRelease(h.publisher, h.verify, h.input)).kind).toBe(
    "already-published",
  );
  expect(h.calls.filter((call) => call === "publish")).toHaveLength(1);
});

test("a stable index publishes its version tag as a release marked Latest", async () => {
  const h = await fixture("v0.1.0");
  expect(await publishRelease(h.publisher, h.verify, h.input)).toEqual({
    kind: "published",
  });
  expect(h.targets[0]).toEqual({
    tag: "v0.1.0",
    commit: "a".repeat(40),
    prerelease: false,
  });
  const build = await fixture();
  await publishRelease(build.publisher, build.verify, build.input);
  expect(build.targets[0]).toEqual(draftTarget);
});

test("the draft carries the notes, or a default that names the version", async () => {
  const h = await fixture("v0.1.0");
  await publishRelease(h.publisher, h.verify, {
    ...h.input,
    notes: "## Added\n\n- Tags ([#21](https://example.test/21))\n",
  });
  expect(h.drafts).toEqual([
    "## Added\n\n- Tags ([#21](https://example.test/21))",
  ]);
  const plain = await fixture("v0.1.0");
  await publishRelease(plain.publisher, plain.verify, plain.input);
  expect(plain.drafts).toEqual([`Quatilo v0.1.0 from ${"a".repeat(40)}.`]);
});

test("a rehearsal reads GitHub, logs every write and makes none", async () => {
  const h = await fixture("v0.1.0");
  const lines: string[] = [];
  const result = await publishRelease(
    rehearsalPublisher(h.publisher, (line) => lines.push(line)),
    h.verify,
    { ...h.input, notes: "## Fixed\n\n- Upgrade" },
  );
  expect(result).toEqual({ kind: "published" });
  expect(h.calls).toEqual([]);
  expect(h.targets).toHaveLength(1);
  expect(lines[0]).toBe(
    `would create the draft v0.1.0 at ${"a".repeat(40)}, with these notes:\n## Fixed\n\n- Upgrade`,
  );
  expect(lines.filter((line) => line.startsWith("would upload"))).toHaveLength(
    5,
  );
  expect(lines.at(-1)).toBe("would publish v0.1.0 and mark it Latest");
  const unpublished = await fixture("v0.1.0");
  unpublished.sources.published = false;
  const first: string[] = [];
  expect(
    await publishRelease(
      rehearsalPublisher(unpublished.publisher, (line) => first.push(line)),
      unpublished.verify,
      unpublished.input,
    ),
  ).toEqual({ kind: "published" });
  expect(first[0]).toBe(
    `would publish ${runtimeSourcesAsset} in ${runtimeSourcesTag} first`,
  );
  expect(unpublished.calls).toEqual([]);
});

test("the GitHub adapter peels an annotated version tag to its commit", async () => {
  const commit = "a".repeat(40);
  const tagObject = "d".repeat(40);
  let peeled = commit;
  const publisher = githubPublisher("example/quatilo", "", async (args) => {
    const endpoint = args.find((value) => value.startsWith("repos/")) ?? "";
    const reply = (value: unknown) => ({
      code: 0,
      output: JSON.stringify(value),
    });
    const release = {
      id: 7,
      draft: true,
      prerelease: false,
      tag_name: "v0.1.0",
      target_commitish: "main",
      assets: [],
    };
    if (endpoint.includes("/releases?")) return reply([[release]]);
    if (endpoint.endsWith("/releases/7")) return reply(release);
    if (endpoint.endsWith("/git/matching-refs/tags/v0.1.0"))
      return reply([
        { ref: "refs/tags/v0.1.0", object: { type: "tag", sha: tagObject } },
      ]);
    if (endpoint.endsWith(`/git/tags/${tagObject}`))
      return reply({ object: { type: "commit", sha: peeled } });
    throw new Error(`unexpected command: ${args}`);
  });
  const target = { tag: "v0.1.0", commit, prerelease: false };
  expect(await publisher.inspect(target)).toMatchObject({
    kind: "draft",
    commit,
  });
  peeled = "b".repeat(40);
  await expect(publisher.inspect(target)).rejects.toThrow("unexpected commit");
});

test("bundles without complete notices or published corresponding source are refused before a draft", async () => {
  const cases: [string, (platform: Platform) => Record<string, string>][] = [
    ["missing", () => ({ LICENSE: "Apache License" })],
    [
      "replacement runtime",
      (platform) => ({
        LICENSE: "Apache License",
        THIRD_PARTY_NOTICES: completeNotices(platform).replace(
          "\n\n",
          "\n\nLocal replacement runtime: rebuilt\n\n",
        ),
      }),
    ],
    [
      "text without a definition",
      (platform) => ({
        LICENSE: "Apache License",
        THIRD_PARTY_NOTICES: completeNotices(platform).replace(
          "[1]\nMIT",
          "[2]\nMIT",
        ),
      }),
    ],
    [
      "linux digest on mac",
      () => ({
        LICENSE: "Apache License",
        THIRD_PARTY_NOTICES: completeNotices("linux-x64"),
      }),
    ],
  ];
  for (const [label, notices] of cases) {
    const h = await fixture(undefined, notices);
    const result = await publishRelease(h.publisher, h.verify, h.input);
    expect({ label, kind: result.kind }).toEqual({ label, kind: "refused" });
    expect("reason" in result && result.reason).toContain(
      "notices are incomplete",
    );
    expect(h.calls).toEqual([]);
  }
  const h = await fixture();
  h.sources.published = false;
  const result = await publishRelease(h.publisher, h.verify, h.input);
  expect(result).toEqual({
    kind: "refused",
    reason: `corresponding source ${runtimeSourcesTag} is not published`,
  });
  expect(h.calls).toEqual([]);
});
