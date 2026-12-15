import { expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGitHubCodeHost } from "../../src/adapters/github-code-host.ts";
import { createGitHubSettings } from "../../src/adapters/github-settings.ts";

test("App credentials never fall back to a PAT or expose its value", async () => {
  const settings = createGitHubSettings({
    workspace: "/missing/workspace",
    repository: "/missing/repository",
    read: async () => ({
      apiUrl: "https://api.github.com",
      env: {
        QUATILO_GITHUB_TOKEN: "do-not-reveal",
        QUATILO_GITHUB_APP_ID: "123",
        QUATILO_GITHUB_INSTALLATION_ID: "456",
        QUATILO_GITHUB_PRIVATE_KEY_FILE: "/missing/key.pem",
      },
    }),
  });
  const result = await settings();
  expect(result.token).toBeNull();
  expect(result.problem).toBeTruthy();
  expect(JSON.stringify(result)).not.toContain("do-not-reveal");
});

test("preserves the explicit PAT mode without an App", async () => {
  const settings = createGitHubSettings({
    workspace: "/missing/workspace",
    repository: "/missing/repository",
    read: async () => ({
      apiUrl: "https://api.github.com",
      env: { QUATILO_GITHUB_TOKEN: "pat" },
    }),
  });
  expect(await settings()).toEqual({
    apiUrl: "https://api.github.com",
    token: "pat",
    problem: null,
  });
});

test("independent App settings issue tokens and refresh after invalidation", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-settings-"));
  const workspace = join(root, "ws");
  const repository = join(root, "repo");
  await mkdir(workspace);
  await mkdir(repository);
  const keyFile = join(root, "key.pem");
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  await writeFile(
    keyFile,
    keys.privateKey.export({ type: "pkcs8", format: "pem" }),
  );
  let calls = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      calls++;
      expect(request.headers.get("authorization")).toStartWith("Bearer ");
      return Response.json(
        {
          token: `installation-${calls}`,
          expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        },
        { status: 201 },
      );
    },
  });
  try {
    const settings = createGitHubSettings({
      workspace,
      repository,
      read: async () => ({
        apiUrl: `http://127.0.0.1:${server.port}`,
        env: {
          QUATILO_GITHUB_APP_ID: "123",
          QUATILO_GITHUB_INSTALLATION_ID: "456",
          QUATILO_GITHUB_PRIVATE_KEY_FILE: keyFile,
        },
      }),
    });
    expect((await settings()).token).toBe("installation-1");
    expect((await settings()).token).toBe("installation-1");
    settings.invalidate();
    expect((await settings()).token).toBe("installation-2");
    expect(calls).toBe(2);
    await rm(keyFile);
    expect((await settings()).token).toBe("installation-2");
    settings.invalidate();
    expect(await settings()).toMatchObject({
      token: null,
      problem: "GitHub App authentication failed",
    });
    expect(calls).toBe(2);
  } finally {
    server.stop(true);
    await rm(root, { recursive: true, force: true });
  }
});

test("App token reaches the review, status and pull request endpoints", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-app-review-"));
  const workspace = join(root, "ws");
  const repository = join(root, "repo");
  await mkdir(workspace);
  await mkdir(repository);
  const keyFile = join(root, "key.pem");
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  await writeFile(
    keyFile,
    keys.privateKey.export({ type: "pkcs8", format: "pem" }),
  );
  const observed: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      observed.push(path);
      if (path.startsWith("/app/"))
        return Response.json(
          {
            token: "installation-token",
            expires_at: new Date(Date.now() + 3_600_000).toISOString(),
          },
          { status: 201 },
        );
      if (request.headers.get("authorization") !== "Bearer installation-token")
        return new Response(null, { status: 401 });
      if (path === "/graphql")
        return Response.json({
          data: {
            repository: {
              pullRequest: {
                headRefOid: "abc",
                reviewDecision: "REVIEW_REQUIRED",
              },
            },
          },
        });
      if (path.endsWith("/status"))
        return Response.json({ total_count: 0, statuses: [] });
      return Response.json({
        number: 1,
        html_url: "https://github.com/acme/repo/pull/1",
        state: "open",
        merged: false,
        mergeable: true,
        mergeable_state: "blocked",
        head: { sha: "abc" },
      });
    },
  });
  try {
    const settings = createGitHubSettings({
      workspace,
      repository,
      read: async () => ({
        apiUrl: `http://127.0.0.1:${server.port}`,
        env: {
          QUATILO_GITHUB_APP_ID: "123",
          QUATILO_GITHUB_INSTALLATION_ID: "456",
          QUATILO_GITHUB_PRIVATE_KEY_FILE: keyFile,
        },
      }),
    });
    const result = await createGitHubCodeHost(settings).read(
      "https://github.com/acme/repo.git",
      1,
    );
    expect(result).toMatchObject({ review: "required", number: 1 });
    expect(observed).toEqual([
      "/app/installations/456/access_tokens",
      "/repos/acme/repo/pulls/1",
      "/graphql",
      "/repos/acme/repo/commits/abc/status",
    ]);
  } finally {
    server.stop(true);
    await rm(root, { recursive: true, force: true });
  }
});
