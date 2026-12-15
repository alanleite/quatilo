import { afterEach, expect, test } from "bun:test";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createTokenProvider,
  signAppJwt,
} from "../../src/adapters/token-provider.ts";
import { tokenProviderContract } from "../../src/testing/token-provider.contract.ts";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
          ),
      ),
  );
});

tokenProviderContract(async () => {
  let now = 1_800_000_000_000;
  let requests = 0;
  let failing = false;
  const server = createServer((_request, response) => {
    requests++;
    response.writeHead(failing ? 401 : 201, {
      "content-type": "application/json",
    });
    response.end(
      JSON.stringify(
        failing
          ? {}
          : {
              token: `token-${requests}`,
              expires_at: new Date(now + 3_600_000).toISOString(),
            },
      ),
    );
    failing = false;
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (typeof address !== "object" || address === null)
    throw new Error("no address");
  const provider = createTokenProvider({
    appId: "123",
    installationId: "456",
    apiUrl: `http://127.0.0.1:${address.port}`,
    now: () => now,
    sign: async () => "test-jwt",
  });
  server.unref();
  return {
    provider,
    expire: () => {
      now += 2_800_000;
    },
    fail: () => {
      failing = true;
    },
    count: () => requests,
  };
});

test("signs an RS256 app JWT with bounded claims", async () => {
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const directory = await mkdtemp(join(tmpdir(), "quatilo-auth-test-"));
  try {
    const keyPath = join(directory, "test.pem");
    await writeFile(
      keyPath,
      keys.privateKey.export({ type: "pkcs8", format: "pem" }),
    );
    const jwt = await signAppJwt("123", keyPath, 1_800_000_000_000);
    const [header, body, signature] = jwt.split(".");
    if (header === undefined || body === undefined || signature === undefined)
      throw new Error("JWT has fewer than three parts");
    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({
      alg: "RS256",
      typ: "JWT",
    });
    expect(JSON.parse(Buffer.from(body, "base64url").toString())).toEqual({
      iss: "123",
      iat: 1_799_999_940,
      exp: 1_800_000_540,
    });
    expect(
      createVerify("RSA-SHA256")
        .update(`${header}.${body}`)
        .verify(keys.publicKey, signature, "base64url"),
    ).toBe(true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects malformed and short-lived tokens without leaking response data", async () => {
  const now = 1_800_000_000_000;
  let body: unknown = {
    token: "secret\nheader",
    expires_at: new Date(now + 3_600_000).toISOString(),
  };
  const server = createServer((_request, response) => {
    response.writeHead(201, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (typeof address !== "object" || address === null)
    throw new Error("no address");
  const provider = createTokenProvider({
    appId: "123",
    installationId: "456",
    apiUrl: `http://127.0.0.1:${address.port}`,
    now: () => now,
    sign: async () => "secret-jwt",
  });
  expect(await provider.get()).toEqual({
    failed: "GitHub App authentication failed",
  });
  body = { token: "secret", expires_at: new Date(now + 60_000).toISOString() };
  expect(await provider.get()).toEqual({
    failed: "GitHub App authentication failed",
  });
  body = {
    token: "valid",
    expires_at: new Date(now + 3_600_000).toISOString(),
  };
  expect(await provider.get()).toEqual({ token: "valid" });
});

test("does not send an App JWT to a redirect target", async () => {
  let received = 0;
  const target = createServer((_request, response) => {
    received++;
    response.writeHead(200);
    response.end();
  });
  servers.push(target);
  await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
  const address = target.address();
  if (typeof address !== "object" || address === null)
    throw new Error("no address");
  const redirect = createServer((_request, response) => {
    response.writeHead(307, { location: `http://127.0.0.1:${address.port}/` });
    response.end();
  });
  servers.push(redirect);
  await new Promise<void>((resolve) =>
    redirect.listen(0, "127.0.0.1", resolve),
  );
  const redirectAddress = redirect.address();
  if (typeof redirectAddress !== "object" || redirectAddress === null)
    throw new Error("no address");
  const provider = createTokenProvider({
    appId: "123",
    installationId: "456",
    apiUrl: `http://127.0.0.1:${redirectAddress.port}`,
    now: () => 1_800_000_000_000,
    sign: async () => "secret-jwt",
  });
  expect(await provider.get()).toEqual({
    failed: "GitHub App authentication failed",
  });
  expect(received).toBe(0);
});

test("unavailable, rejected or malformed exchanges fail without exposing secrets", async () => {
  let status = 429;
  const server = createServer((_request, response) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(status === 200 ? "not-json-secret" : '{"message":"secret"}');
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (typeof address !== "object" || address === null)
    throw new Error("no address");
  const provider = createTokenProvider({
    appId: "123",
    installationId: "456",
    apiUrl: `http://127.0.0.1:${address.port}`,
    now: () => 1_800_000_000_000,
    sign: async () => "test-jwt-secret",
  });
  for (const code of [429, 503, 200]) {
    status = code;
    const answer = await provider.get();
    expect(answer).toEqual({ failed: "GitHub App authentication failed" });
    expect(JSON.stringify(answer)).not.toContain("secret");
  }
  const brokenKey = createTokenProvider({
    appId: "123",
    installationId: "456",
    apiUrl: `http://127.0.0.1:${address.port}`,
    now: () => 1_800_000_000_000,
    sign: () => signAppJwt("123", "/missing/private-key", 1_800_000_000_000),
  });
  expect(await brokenKey.get()).toEqual({
    failed: "GitHub App authentication failed",
  });
});

test("a replaced key is read on the next refresh, not while a token is cached", async () => {
  const directory = await mkdtemp(join(tmpdir(), "quatilo-key-rotation-"));
  const keyFile = join(directory, "key.pem");
  const first = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const second = generateKeyPairSync("rsa", { modulusLength: 2048 });
  let now = 1_800_000_000_000;
  const authorizations: string[] = [];
  const server = createServer((request, response) => {
    authorizations.push(request.headers.authorization ?? "");
    response.writeHead(201, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        token: `token-${authorizations.length}`,
        expires_at: new Date(now + 3_600_000).toISOString(),
      }),
    );
  });
  servers.push(server);
  try {
    await writeFile(
      keyFile,
      first.privateKey.export({ type: "pkcs8", format: "pem" }),
    );
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (typeof address !== "object" || address === null)
      throw new Error("no address");
    const provider = createTokenProvider({
      appId: "123",
      installationId: "456",
      apiUrl: `http://127.0.0.1:${address.port}`,
      now: () => now,
      sign: () => signAppJwt("123", keyFile, now),
    });
    expect(await provider.get()).toEqual({ token: "token-1" });
    await writeFile(
      keyFile,
      second.privateKey.export({ type: "pkcs8", format: "pem" }),
    );
    expect(await provider.get()).toEqual({ token: "token-1" });
    now += 2_800_000;
    expect(await provider.get()).toEqual({ token: "token-2" });
    expect(authorizations).toHaveLength(2);
    const verify = (authorization: string, key: typeof first.publicKey) => {
      const [header, payload, signature] = authorization
        .replace("Bearer ", "")
        .split(".");
      if (!header || !payload || !signature) return false;
      return createVerify("RSA-SHA256")
        .update(`${header}.${payload}`)
        .verify(key, signature, "base64url");
    };
    expect(verify(authorizations[0] ?? "", first.publicKey)).toBe(true);
    expect(verify(authorizations[1] ?? "", second.publicKey)).toBe(true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("invalidation starts a new refresh without reusing or caching an older in-flight one", async () => {
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  let signatures = 0;
  let requests = 0;
  const server = createServer((_request, response) => {
    requests++;
    response.writeHead(201, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        token: `token-${requests}`,
        expires_at: new Date(1_800_003_600_000).toISOString(),
      }),
    );
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (typeof address !== "object" || address === null)
    throw new Error("no address");
  const provider = createTokenProvider({
    appId: "123",
    installationId: "456",
    apiUrl: `http://127.0.0.1:${address.port}`,
    now: () => 1_800_000_000_000,
    sign: async () => {
      signatures++;
      if (signatures === 1) await blocked;
      return "test-jwt";
    },
  });
  try {
    const old = provider.get();
    provider.invalidate();
    expect(await provider.get()).toEqual({ token: "token-1" });
    release();
    expect(await old).toEqual({ failed: "GitHub App authentication failed" });
    expect(await provider.get()).toEqual({ token: "token-1" });
    expect(requests).toBe(2);
  } finally {
    release();
  }
});
