// The relay of a standalone page: requests queue for a driver, which answers
// them whole or in pieces; an aborted request leaves the queue.
import { expect, test } from "bun:test";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { createRelay } from "../../src/adapters/page/relay.ts";

test("a call waits in the queue until the driver answers it", async () => {
  const relay = createRelay();
  const api = createHttpStudioApi("/api", relay.fetch);
  const answer = api.signIn("ana", "secret-password");
  const [request, ...rest] = relay.control.pending();
  expect(rest).toEqual([]);
  expect(request).toEqual({
    id: 1,
    method: "POST",
    path: "/api/sessions",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "ana", password: "secret-password" }),
  });
  expect(relay.control.pending()).toEqual([]);
  relay.control.answer(
    1,
    201,
    "application/json",
    JSON.stringify({
      token: "t",
      username: "ana",
      expiresAt: "2999-01-01T00:00:00Z",
    }),
  );
  expect(await answer).toEqual({
    token: "t",
    username: "ana",
    expiresAt: "2999-01-01T00:00:00Z",
  });
});

test("an answer cut off, unreadable or empty is not a success; a 204 is", async () => {
  const answering = (response: () => Response) =>
    createHttpStudioApi("/api", async () => response());
  const cut = answering(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new Error("connection lost"));
          },
        }),
        { status: 200 },
      ),
  );
  expect(await cut.artifacts("t")).toMatchObject({ code: "unreachable" });
  const truncated = answering(
    () => new Response('{"artifacts": [', { status: 200 }),
  );
  expect(await truncated.artifacts("t")).toMatchObject({ code: "unreachable" });
  const empty = answering(() => new Response("", { status: 201 }));
  expect(await empty.signIn("ana", "x")).toMatchObject({ code: "unreachable" });
  const saved = answering(() => new Response(null, { status: 204 }));
  expect(await saved.saveInput("t", "r", "s", "f", 1, "v")).toBeNull();
});

test("a call whose signal already aborted is refused at once and never queued", async () => {
  const relay = createRelay();
  const abort = new AbortController();
  abort.abort();
  await expect(
    relay.fetch("/api/catalog", { signal: abort.signal }),
  ).rejects.toThrow();
  expect(relay.control.pending()).toEqual([]);
});

test("a stream arrives in pieces, and an abort removes it", async () => {
  const relay = createRelay();
  const api = createHttpStudioApi("/api", relay.fetch);
  const abort = new AbortController();
  const seen: unknown[] = [];
  const reading = (async () => {
    for await (const event of api.updates("t", "a1", abort.signal)) {
      seen.push(event);
      if (seen.length === 3) abort.abort();
    }
  })();
  await Bun.sleep(1);
  const [request] = relay.control.pending();
  expect(request?.path).toBe("/api/artifacts/a1/updates");
  expect(request?.headers.authorization).toBe("Bearer t");
  relay.control.open(request?.id ?? 0, 200, "text/event-stream");
  relay.control.push(request?.id ?? 0, ": connected\n\n");
  relay.control.push(request?.id ?? 0, "event: changed\ndata: \n\n");
  await reading;
  expect(seen).toEqual(["open", "alive", "changed"]);
  relay.control.push(request?.id ?? 0, "event: changed\n\n");
  expect(relay.control.pending()).toEqual([]);
});

test("an updates stream that breaks after opening says so", async () => {
  let push: ReadableStreamDefaultController<Uint8Array> | undefined;
  const api = createHttpStudioApi(
    "/api",
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            push = controller;
          },
        }),
        { status: 200, headers: { "content-type": "text/event-stream" } },
      ),
  );
  const seen: unknown[] = [];
  const reading = (async () => {
    for await (const event of api.updates(
      "t",
      "a",
      new AbortController().signal,
    ))
      seen.push(typeof event === "string" ? event : event.code);
  })();
  await Bun.sleep(5);
  push?.enqueue(new TextEncoder().encode(": connected\n\n"));
  await Bun.sleep(5);
  push?.error(new Error("connection lost"));
  await reading;
  expect(seen).toEqual(["open", "alive", "unreachable"]);
});
