import { expect, test } from "bun:test";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { isApiRefusal } from "../../src/domain/api.ts";

test("version files use the bearer and exact encoded path and return text, not JSON", async () => {
  const requests: { url: string; init?: RequestInit }[] = [];
  const api = createHttpStudioApi("/api", async (url, init) => {
    requests.push({ url, init });
    return new Response('{"flag":"<test>"}');
  });
  expect(
    await api.versionFile("secret-token", "run", "step", 2, "folder/a b.json"),
  ).toBe('{"flag":"<test>"}');
  expect(requests[0]?.url).toBe(
    "/api/flow-runs/run/steps/step/versions/2/files/folder/a%20b.json",
  );
  expect(requests[0]?.init?.headers).toEqual({
    authorization: "Bearer secret-token",
  });
  expect(requests[0]?.url).not.toContain("secret-token");
});

test("file errors, broken responses, invalid UTF-8 and unsafe paths are refused", async () => {
  for (const fetcher of [
    async () =>
      new Response(
        JSON.stringify({ error: { code: "not-found", message: "missing" } }),
        { status: 404 },
      ),
    async () => {
      throw new Error("offline");
    },
    async () => new Response(new Uint8Array([0xff])),
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new Error("broken"));
          },
        }),
      ),
  ]) {
    const answer = await createHttpStudioApi("/api", fetcher).versionFile(
      "token",
      "run",
      "step",
      1,
      "spec.md",
    );
    expect(isApiRefusal(answer)).toBe(true);
  }
  let calls = 0;
  const api = createHttpStudioApi("/api", async () => {
    calls++;
    return new Response("wrong");
  });
  for (const path of [
    "../spec.md",
    "/spec.md",
    "a/../spec.md",
    "a//b",
    ".",
    "a\\b",
  ]) {
    expect(
      isApiRefusal(await api.versionFile("token", "run", "step", 1, path)),
    ).toBe(true);
  }
  expect(calls).toBe(0);
});
