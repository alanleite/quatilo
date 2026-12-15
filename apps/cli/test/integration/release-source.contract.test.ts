import { expect, test } from "bun:test";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Platform,
  releasePrograms,
  schemaFiles,
} from "@quatilo/release-schema";
import {
  createLocalReleaseSource,
  createReleaseSource,
} from "../../src/adapters/release-source";
import { releaseSourceContract } from "../../src/testing/release-source.contract";

const commit = "a".repeat(40);
const timestamp = "2026-12-11T12:00:00Z";
const digest = `sha256:${"b".repeat(64)}`;
const hash = (text: string) =>
  `sha256:${new Bun.CryptoHasher("sha256").update(text).digest("hex")}`;
const repository = { private: true, full_name: "example/quatilo" };
const tag = `release-${commit}`;
const files = Object.fromEntries(
  [...releasePrograms, ...schemaFiles].map((name) => [name, digest]),
);
const bundle = (platform: Platform) => ({
  archive: `quatilo-${platform}.tar.gz`,
  digest: hash("a"),
  manifest: { commit, timestamp, platform, schema: digest, files },
});
const index = JSON.stringify({
  commit,
  timestamp,
  bundles: {
    "darwin-arm64": bundle("darwin-arm64"),
    "linux-x64": bundle("linux-x64"),
  },
});
const asset = (id: number, name: string, text: string) => ({
  id,
  name,
  size: new TextEncoder().encode(text).length,
  digest: hash(text),
  state: "uploaded",
});
const assets = [
  asset(1, "release.json", index),
  asset(3, "quatilo-darwin-arm64.tar.gz", "a"),
  asset(4, "quatilo-linux-x64.tar.gz", "a"),
];
const listing = {
  draft: false,
  prerelease: false,
  published_at: timestamp,
  created_at: timestamp,
  tag_name: tag,
  assets,
};
const signedListing = {
  ...listing,
  assets: [...assets, asset(5, "release.evidence", "attestation")],
};

const testChannel = { kind: "channel", channel: "test" } as const;
const localRequest = {
  root: "/versions",
  repository: "example/quatilo",
  platform: "linux-x64" as const,
  selection: testChannel,
};

releaseSourceContract("local release", async () => {
  const folder = await mkdtemp(join(tmpdir(), "q-release-source-"));
  await writeFile(join(folder, "release.json"), index);
  await writeFile(join(folder, "quatilo-linux-x64.tar.gz"), "a");
  return {
    source: createLocalReleaseSource(folder),
    request: localRequest,
    newestCommit: commit,
    close: async () => rm(folder, { recursive: true, force: true }),
  };
});

test("the local source refuses an old index on arm64 and selects a native archive when present", async () => {
  const folder = await mkdtemp(join(tmpdir(), "q-release-source-arm-"));
  const source = createLocalReleaseSource(folder);
  const request = { ...localRequest, platform: "linux-arm64" as const };
  const manifest = join(folder, "release.json");
  try {
    await writeFile(manifest, index);
    expect(await source.latest(request)).toEqual({
      kind: "refused",
      reason: "release has no linux-arm64 bundle",
    });
    const release = JSON.parse(index);
    release.bundles["linux-arm64"] = bundle("linux-arm64");
    await writeFile(manifest, JSON.stringify(release));
    await writeFile(join(folder, "quatilo-linux-arm64.tar.gz"), "arm archive");
    const result = await source.latest(request);
    expect(
      result.kind === "release" &&
        new TextDecoder().decode(result.input.archive),
    ).toBe("arm archive");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("the local source rejects malformed metadata, the wrong archive, links and missing signature evidence", async () => {
  const folder = await mkdtemp(join(tmpdir(), "q-release-source-"));
  const source = createLocalReleaseSource(folder);
  try {
    const manifest = join(folder, "release.json");
    await writeFile(manifest, "{");
    expect(await source.latest(localRequest)).toMatchObject({
      kind: "refused",
      reason: "release.json is invalid",
    });
    await writeFile(manifest, index);
    const otherArchive = "quatilo-darwin-arm64.tar.gz";
    const archive = join(folder, "quatilo-linux-x64.tar.gz");
    await writeFile(join(folder, otherArchive), "a");
    expect(await source.latest(localRequest)).toMatchObject({
      kind: "refused",
      reason: "platform archive is unavailable: quatilo-linux-x64.tar.gz",
    });
    await symlink(otherArchive, archive);
    expect(await source.latest(localRequest)).toMatchObject({
      kind: "refused",
    });
    await rm(archive);
    await writeFile(archive, "a");
    expect(
      await createLocalReleaseSource(folder, true).latest(localRequest),
    ).toMatchObject({
      kind: "refused",
      reason: "release.evidence is required for GitHub provenance",
    });
    await writeFile(join(folder, "release.evidence"), "signature");
    const signed = await createLocalReleaseSource(folder, true).latest(
      localRequest,
    );
    expect(
      signed.kind === "release" &&
        new TextDecoder().decode(signed.input.evidence),
    ).toBe("signature");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

releaseSourceContract("GitHub stand-in", async () => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (request.headers.get("Authorization") !== "Bearer synthetic")
        return new Response(null, { status: 401 });
      if (path === "/repos/example/quatilo") return Response.json(repository);
      if (path.endsWith("/releases"))
        return Response.json([
          {
            draft: false,
            prerelease: false,
            published_at: "2026-12-12T12:00:00Z",
            assets: [],
          },
          listing,
        ]);
      if (path.endsWith("/assets/1")) return new Response(index);
      if (path.endsWith("/assets/3") || path.endsWith("/assets/4"))
        return new Response("a");
      return new Response(null, { status: 404 });
    },
  });
  const source = createReleaseSource({
    token: async () => "synthetic",
    fetcher: (url, options) => {
      const original = new URL(String(url));
      return fetch(
        `http://127.0.0.1:${server.port}${original.pathname}${original.search}`,
        options,
      );
    },
  });
  return {
    source,
    request: localRequest,
    newestCommit: commit,
    close: async () => {
      await server.stop(true);
    },
  };
});

releaseSourceContract(
  "public GitHub release without credentials",
  async () => ({
    source: createReleaseSource({
      token: async () => {
        throw new Error("public releases do not request a token");
      },
      fetcher: async (url, options) => {
        expect(new Headers(options.headers).get("authorization")).toBeNull();
        if (url.pathname === "/repos/Example/Quatilo")
          return Response.json({ ...repository, private: false });
        if (url.pathname.endsWith("/releases"))
          return Response.json([signedListing]);
        if (url.pathname.endsWith("/assets/1")) return new Response(index);
        if (url.pathname.endsWith("/assets/4")) return new Response("a");
        if (url.pathname.endsWith("/assets/5"))
          return new Response("attestation");
        return new Response(null, { status: 404 });
      },
    }),
    request: { ...localRequest, repository: "Example/Quatilo" },
    newestCommit: commit,
    close: async () => {},
  }),
);

test("rejects redirects to an untrusted host before sending credentials", async () => {
  let calls = 0;
  const source = createReleaseSource({
    fetcher: async () => {
      calls++;
      return new Response(null, {
        status: 302,
        headers: { location: "https://evil.invalid/steal" },
      });
    },
  });
  expect((await source.latest(localRequest)).kind).toBe("refused");
  expect(calls).toBe(1);
});

test("does not forward repository credentials to a permitted asset host", async () => {
  const authorizations: (string | null)[] = [];
  const source = createReleaseSource({
    token: async () => "synthetic",
    fetcher: async (url, options) => {
      const authorization = new Headers(options.headers).get("authorization");
      authorizations.push(authorization);
      if (url.pathname === "/repos/example/quatilo")
        return authorization
          ? Response.json(repository)
          : new Response(null, { status: 404 });
      if (url.pathname.endsWith("/releases")) return Response.json([listing]);
      return url.hostname === "api.github.com"
        ? new Response(null, {
            status: 302,
            headers: {
              location: "https://release-assets.githubusercontent.com/asset",
            },
          })
        : new Response(index);
    },
  });
  expect((await source.latest(localRequest)).kind).toBe("refused");
  expect(authorizations).toEqual([
    null,
    "Bearer synthetic",
    "Bearer synthetic",
    "Bearer synthetic",
    null,
    "Bearer synthetic",
    null,
  ]);
});

test("an invalid index is refused rather than silently selecting an older release", async () => {
  const paths: string[] = [];
  const source = createReleaseSource({
    fetcher: async (url) => {
      paths.push(url.pathname);
      if (url.pathname === "/repos/example/quatilo")
        return Response.json({ ...repository, private: false });
      if (url.pathname.endsWith("/releases"))
        return Response.json([
          {
            ...listing,
            published_at: "2026-12-12T12:00:00Z",
            created_at: "2026-12-12T12:00:00Z",
            assets: [asset(1, "release.json", "{invalid"), ...assets.slice(1)],
          },
          listing,
        ]);
      return new Response("{invalid");
    },
  });
  expect((await source.latest(localRequest)).kind).toBe("refused");
  expect(paths).toHaveLength(3);
});

test("uses credentials when a public listing hits an anonymous limit", async () => {
  const attempts: (string | null)[] = [];
  const source = createReleaseSource({
    token: async () => "synthetic",
    fetcher: async (url, options) => {
      const authorization = new Headers(options.headers).get("authorization");
      if (url.pathname === "/repos/example/quatilo")
        return Response.json({ ...repository, private: false });
      if (url.pathname.endsWith("/releases")) {
        attempts.push(authorization);
        return authorization
          ? Response.json([signedListing])
          : new Response(null, { status: 403 });
      }
      if (url.pathname.endsWith("/assets/1")) return new Response(index);
      if (url.pathname.endsWith("/assets/5"))
        return new Response("attestation");
      return new Response("a");
    },
  });
  expect((await source.latest(localRequest)).kind).toBe("release");
  expect(attempts).toEqual([null, "Bearer synthetic"]);
});

test("a complete public release without provenance is refused", async () => {
  const source = createReleaseSource({
    fetcher: async (url) => {
      if (url.pathname === "/repos/example/quatilo")
        return Response.json({ ...repository, private: false });
      if (url.pathname.endsWith("/releases")) return Response.json([listing]);
      return new Response(index);
    },
  });
  expect(await source.latest(localRequest)).toEqual({
    kind: "refused",
    reason: "release.evidence is required for GitHub provenance",
  });
});

test("refuses a private repository without a read token or a different repository", async () => {
  const unavailable = createReleaseSource({
    fetcher: async () => new Response(null, { status: 404 }),
  });
  expect(await unavailable.latest(localRequest)).toMatchObject({
    kind: "refused",
    reason:
      "GitHub release repository is unavailable; private repositories require a read token",
  });
  const different = createReleaseSource({
    fetcher: async () =>
      Response.json({ private: false, full_name: "other/quatilo" }),
  });
  expect((await different.latest(localRequest)).kind).toBe("refused");
});

const stableIndex = (version: string) =>
  JSON.stringify({
    version,
    commit,
    timestamp,
    bundles: {
      "darwin-arm64": {
        ...bundle("darwin-arm64"),
        manifest: { version, ...bundle("darwin-arm64").manifest },
      },
      "linux-x64": {
        ...bundle("linux-x64"),
        manifest: { version, ...bundle("linux-x64").manifest },
      },
    },
  });

function channelSource(
  releases: readonly Readonly<{
    tag: string;
    index: string;
    prerelease?: boolean;
    created: string;
  }>[],
) {
  const bodies = new Map<number, string>();
  const entries = releases.map((release, position) => {
    const base = 100 * (position + 1);
    bodies.set(base + 1, release.index);
    bodies.set(base + 4, "a");
    bodies.set(base + 5, "attestation");
    return {
      id: base,
      draft: false,
      prerelease: release.prerelease ?? false,
      published_at: release.created,
      created_at: release.created,
      tag_name: release.tag,
      assets: [
        asset(base + 1, "release.json", release.index),
        asset(base + 3, "quatilo-darwin-arm64.tar.gz", "a"),
        asset(base + 4, "quatilo-linux-x64.tar.gz", "a"),
        asset(base + 5, "release.evidence", "attestation"),
      ],
    };
  });
  return createReleaseSource({
    fetcher: async (url) => {
      if (url.pathname === "/repos/example/quatilo")
        return Response.json({ ...repository, private: false });
      if (url.pathname.endsWith("/releases")) return Response.json(entries);
      const body = bodies.get(Number(url.pathname.split("/").at(-1)));
      return body === undefined
        ? new Response(null, { status: 404 })
        : new Response(body);
    },
  });
}

const channelReleases = [
  {
    tag: "v0.1.0",
    index: stableIndex("v0.1.0"),
    created: "2026-12-10T12:00:00Z",
  },
  {
    tag: "v0.10.0",
    index: stableIndex("v0.10.0"),
    created: "2026-12-11T12:00:00Z",
  },
  {
    tag: "v0.9.0",
    index: stableIndex("v0.9.0"),
    created: "2026-12-12T12:00:00Z",
  },
  {
    tag: "v0.11.0",
    index: stableIndex("v0.11.0"),
    prerelease: true,
    created: "2026-12-13T12:00:00Z",
  },
  { tag, index, prerelease: true, created: "2026-12-14T12:00:00Z" },
];

test("the stable channel takes the highest version and never a pre-release", async () => {
  const result = await channelSource(channelReleases).latest({
    ...localRequest,
    selection: { kind: "channel", channel: "stable" },
  });
  expect(result.kind).toBe("release");
  if (result.kind !== "release") return;
  expect(result.identity).toEqual({ version: "v0.10.0", commit, timestamp });
  expect(new TextDecoder().decode(result.input.index)).toBe(
    stableIndex("v0.10.0"),
  );
});

test("the test channel takes the newest test build, pre-release or not", async () => {
  const result = await channelSource(channelReleases).latest(localRequest);
  expect(result.kind).toBe("release");
  if (result.kind === "release")
    expect(result.identity).toEqual({ version: null, commit, timestamp });
  expect(
    (await channelSource(channelReleases.slice(0, 3)).latest(localRequest))
      .kind,
  ).toBe("refused");
});

test("an exact tag selects that release, but a pre-release is never a stable version", async () => {
  const source = channelSource(channelReleases);
  const exact = await source.latest({
    ...localRequest,
    selection: { kind: "tag", tag: "v0.1.0" },
  });
  expect(exact.kind === "release" && exact.identity.version).toBe("v0.1.0");
  const build = await source.latest({
    ...localRequest,
    selection: { kind: "tag", tag },
  });
  expect(build.kind === "release" && build.identity.version).toBeNull();
  expect(
    await source.latest({
      ...localRequest,
      selection: { kind: "tag", tag: "v0.11.0" },
    }),
  ).toEqual({ kind: "refused", reason: "release v0.11.0 is unavailable" });
  expect(
    (
      await source.latest({
        ...localRequest,
        selection: { kind: "tag", tag: "latest" },
      })
    ).kind,
  ).toBe("refused");
});

test("a tag that differs from its index's version is refused", async () => {
  for (const releases of [
    [{ tag: "v0.2.0", index: stableIndex("v0.1.0"), created: timestamp }],
    [{ tag: "v0.2.0", index, created: timestamp }],
    [{ tag, index: stableIndex("v0.1.0"), created: timestamp }],
  ])
    expect(
      await channelSource(releases).latest({
        ...localRequest,
        selection: { kind: "tag", tag: releases[0].tag },
      }),
    ).toEqual({ kind: "refused", reason: "release index is invalid" });
});

test("the local source identifies the version of a transferred stable bundle", async () => {
  const folder = await mkdtemp(join(tmpdir(), "q-release-source-"));
  try {
    await writeFile(join(folder, "release.json"), stableIndex("v0.1.0"));
    await writeFile(join(folder, "quatilo-linux-x64.tar.gz"), "a");
    const result = await createLocalReleaseSource(folder).latest(localRequest);
    expect(result.kind === "release" && result.identity).toEqual({
      version: "v0.1.0",
      commit,
      timestamp,
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
