import { createSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { authenticationFailure, trustedApi } from "../domain/token.ts";
import type { TokenProvider } from "../ports.ts";

const marginMs = 15 * 60 * 1000;

export async function signAppJwt(
  appId: string,
  keyFile: string,
  now: number,
): Promise<string> {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const seconds = Math.floor(now / 1000);
  const body = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iat: seconds - 60,
    exp: seconds + 540,
    iss: appId,
  })}`;
  const key = await readFile(keyFile, "utf8");
  const signature = createSign("RSA-SHA256")
    .update(body)
    .sign(key, "base64url");
  return `${body}.${signature}`;
}

export function createTokenProvider(
  input: Readonly<{
    appId: string;
    installationId: string;
    apiUrl: string;
    now: () => number;
    sign: () => Promise<string | null>;
  }>,
): TokenProvider {
  let cached: Readonly<{ token: string; expires: number }> | null = null;
  let pending: Promise<Awaited<ReturnType<TokenProvider["get"]>>> | null = null;
  let generation = 0;
  const get = async (): ReturnType<TokenProvider["get"]> => {
    if (cached !== null && cached.expires - input.now() >= marginMs)
      return { token: cached.token };
    if (pending !== null) return pending;
    const active = generation;
    const refresh = (async () => {
      try {
        if (
          !/^\d+$/.test(input.appId) ||
          !/^\d+$/.test(input.installationId) ||
          !trustedApi(input.apiUrl)
        )
          return authenticationFailure();
        const jwt = await input.sign();
        if (jwt === null) return authenticationFailure();
        const response = await fetch(
          `${input.apiUrl.replace(/\/$/, "")}/app/installations/${input.installationId}/access_tokens`,
          {
            method: "POST",
            headers: {
              authorization: `Bearer ${jwt}`,
              accept: "application/vnd.github+json",
              "user-agent": "quatilo",
              "x-github-api-version": "2022-11-28",
            },
            redirect: "error",
            signal: AbortSignal.timeout(15_000),
          },
        );
        if (!response.ok) return authenticationFailure();
        const body = (await response.json()) as {
          token?: unknown;
          expires_at?: unknown;
        };
        const expires =
          typeof body.expires_at === "string"
            ? Date.parse(body.expires_at)
            : NaN;
        if (
          typeof body.token !== "string" ||
          body.token.length === 0 ||
          [...body.token].some(
            (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
          ) ||
          !Number.isFinite(expires) ||
          expires - input.now() < marginMs ||
          active !== generation
        )
          return authenticationFailure();
        cached = { token: body.token, expires };
        return { token: body.token };
      } catch {
        return authenticationFailure();
      }
    })();
    pending = refresh;
    try {
      return await refresh;
    } finally {
      if (pending === refresh) pending = null;
    }
  };
  return {
    get,
    invalidate: () => {
      generation++;
      cached = null;
      pending = null;
    },
  };
}
