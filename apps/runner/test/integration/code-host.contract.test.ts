// The CodeHost contract on the GitHub adapter, against a local stand-in of
// GitHub's API (specs/015-runner-repositories, research R11): no test
// reaches GitHub, so what the real GitHub answers stays unverified here.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGitHubCodeHost } from "../../src/adapters/github-code-host.ts";
import { codeHostSuite } from "../../src/testing/code-host.contract.ts";
import { type StandIn, startGitHubStandIn } from "./github-stand-in.ts";

const token = "quatilo-test-token-not-a-secret-9b1e";
const folder = mkdtempSync(join(tmpdir(), "quatilo-code-host-"));
const tokenFile = join(folder, "token");
writeFileSync(tokenFile, `${token}\n`);
const standIns: StandIn[] = [];

afterAll(async () => {
  for (const s of standIns) await s.stop();
  rmSync(folder, { recursive: true, force: true });
});

const start = (failing = false) => {
  const standIn = startGitHubStandIn({ failing });
  standIns.push(standIn);
  return standIn;
};

codeHostSuite("GitHub adapter against a local stand-in", async () => {
  const standIn = start();
  return {
    host: createGitHubCodeHost({ apiUrl: standIn.url, tokenFile }),
    repository: (owner, name) => `https://github.com/${owner}/${name}.git`,
    failing: () => createGitHubCodeHost({ apiUrl: start(true).url, tokenFile }),
    pulls: async (repository) => {
      const [, owner = "", name = ""] =
        /github\.com\/([^/]+)\/([^/.]+)/.exec(repository) ?? [];
      return standIn.pulls(owner, name);
    },
  };
});

test("every request carries the token as a bearer and names the repository; the token comes from its file", async () => {
  const standIn = start();
  const host = createGitHubCodeHost({ apiUrl: `${standIn.url}/`, tokenFile });
  const opened = await host.ensurePullRequest({
    repository: "git@github.com:acme/shop.git",
    branch: "quatilo/art-1",
    base: "main",
    title: "t",
    body: "b",
  });
  expect(opened.kind).toBe("opened");
  const requests = standIn.requests();
  expect(requests.map((r) => r.method)).toEqual(["GET", "POST"]);
  expect(requests[0]?.path).toBe(
    "/repos/acme/shop/pulls?state=open&head=acme%3Aquatilo%2Fart-1&base=main",
  );
  for (const r of requests) expect(r.authorization).toBe(`Bearer ${token}`);
});

test("an IPv4 listener can share a port without intercepting or reaching the stand-in", async () => {
  const preview = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response("preview"),
  });
  try {
    const standIn = startGitHubStandIn({ port: preview.port });
    standIns.push(standIn);
    expect(await (await fetch(preview.url)).text()).toBe("preview");
    expect(standIn.requests()).toEqual([]);
    const path = "/repos/acme/shop/pulls";
    const response = await fetch(`${standIn.url}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(await response.json()).toEqual([]);
    expect(standIn.requests()).toEqual([
      { method: "GET", path, authorization: `Bearer ${token}` },
    ]);
  } finally {
    await preview.stop(true);
  }
});

test("a 422 lists again and reports the pull request found", async () => {
  const standIn = start();
  standIn.answer422Once();
  const host = createGitHubCodeHost({ apiUrl: standIn.url, tokenFile });
  const result = await host.ensurePullRequest({
    repository: "https://github.com/acme/shop.git",
    branch: "quatilo/art-2",
    base: "main",
    title: "t",
    body: "b",
  });
  expect(result).toMatchObject({ kind: "found", number: 1 });
  expect(standIn.requests().map((r) => r.method)).toEqual([
    "GET",
    "POST",
    "GET",
  ]);
});

test("an unreadable token file fails before any request", async () => {
  const standIn = start();
  const host = createGitHubCodeHost({
    apiUrl: standIn.url,
    tokenFile: join(folder, "missing"),
  });
  const result = await host.ensurePullRequest({
    repository: "https://github.com/acme/shop.git",
    branch: "quatilo/art-3",
    base: "main",
    title: "t",
    body: "b",
  });
  expect(result.kind).toBe("failed");
  expect(result).toMatchObject({
    reason: "the code host token's file cannot be read",
  });
  expect(standIn.requests()).toEqual([]);
});

test("App credentials are acquired separately for each request without fallback", async () => {
  const standIn = start();
  let calls = 0;
  const host = createGitHubCodeHost({
    apiUrl: standIn.url,
    credential: {
      async get() {
        calls++;
        return { token: `installation-${calls}` };
      },
      invalidate() {},
    },
  });
  const result = await host.ensurePullRequest({
    repository: "https://github.com/acme/shop.git",
    branch: "quatilo/art-app",
    base: "main",
    title: "t",
    body: "b",
  });
  expect(result.kind).toBe("opened");
  expect(standIn.requests().map((request) => request.authorization)).toEqual([
    "Bearer installation-1",
    "Bearer installation-2",
  ]);
});

test("an unavailable App credential does not reach the code host or result", async () => {
  const standIn = start();
  const host = createGitHubCodeHost({
    apiUrl: standIn.url,
    credential: {
      async get() {
        return { failed: "test-secret-from-provider" };
      },
      invalidate() {},
    },
  });
  const result = await host.ensurePullRequest({
    repository: "https://github.com/acme/shop.git",
    branch: "quatilo/art-app",
    base: "main",
    title: "t",
    body: "b",
  });
  expect(result.kind).toBe("failed");
  expect(JSON.stringify(result)).not.toContain("test-secret-from-provider");
  expect(standIn.requests()).toEqual([]);
});

test("App authentication failure invalidates the token without retrying", async () => {
  let requests = 0;
  let invalidated = 0;
  const server = Bun.serve({
    hostname: "::1",
    port: 0,
    fetch() {
      requests++;
      return new Response("sentinel-secret", { status: 401 });
    },
  });
  try {
    const host = createGitHubCodeHost({
      apiUrl: server.url.origin,
      credential: {
        async get() {
          return { token: "sentinel-secret" };
        },
        invalidate() {
          invalidated++;
        },
      },
    });
    const result = await host.ensurePullRequest({
      repository: "https://github.com/acme/shop.git",
      branch: "quatilo/art-app",
      base: "main",
      title: "t",
      body: "b",
    });
    expect(result.kind).toBe("failed");
    expect(JSON.stringify(result)).not.toContain("sentinel-secret");
    expect(requests).toBe(1);
    expect(invalidated).toBe(1);
  } finally {
    server.stop(true);
  }
});

test("an uncertain PR creation is not replayed", async () => {
  const methods: string[] = [];
  const server = Bun.serve({
    hostname: "::1",
    port: 0,
    fetch(request) {
      methods.push(request.method);
      return request.method === "GET"
        ? Response.json([])
        : new Response(null, { status: 502 });
    },
  });
  try {
    const host = createGitHubCodeHost({
      apiUrl: server.url.origin,
      credential: {
        async get() {
          return { token: "test-token" };
        },
        invalidate() {},
      },
    });
    const result = await host.ensurePullRequest({
      repository: "https://github.com/acme/shop.git",
      branch: "quatilo/art-app",
      base: "main",
      title: "t",
      body: "b",
    });
    expect(result.kind).toBe("failed");
    expect(methods).toEqual(["GET", "POST"]);
  } finally {
    server.stop(true);
  }
});
