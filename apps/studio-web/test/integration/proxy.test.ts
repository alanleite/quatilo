import { expect, test } from "bun:test";
import { createProxy } from "../../src/adapters/proxy.ts";

test("the proxy refuses an oversized request before forwarding it", async () => {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response(),
  });
  try {
    const proxy = createProxy(`http://127.0.0.1:${server.port}`);
    const answer = await proxy(
      new Request("http://localhost/api/artifacts/a/files", {
        method: "POST",
        body: new Uint8Array(10_100_001),
      }),
    );
    expect(answer.status).toBe(413);
  } finally {
    server.stop(true);
  }
});

test("the proxy refuses unauthorized and inaccessible uploads without reading their bodies", async () => {
  const methods: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      methods.push(request.method);
      const status = Number(new URL(request.url).pathname.split("/")[2]);
      return Response.json({ error: { code: "refused" } }, { status });
    },
  });
  try {
    for (const status of [401, 403, 404]) {
      let reads = 0;
      const body = new ReadableStream<Uint8Array>(
        {
          pull() {
            reads++;
          },
        },
        { highWaterMark: 0 },
      );
      const response = await createProxy(`http://127.0.0.1:${server.port}`)(
        new Request(`http://localhost/api/artifacts/${status}/files`, {
          method: "POST",
          body,
        }),
      );
      expect(response.status).toBe(status);
      expect(reads).toBe(0);
    }
    expect(methods).toEqual(["GET", "GET", "GET"]);
  } finally {
    server.stop(true);
  }
});

test("the proxy forwards an unbounded-length chunked body intact and keeps download protections", async () => {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      return new Response(await request.arrayBuffer(), {
        headers: {
          "content-disposition": "attachment; filename=reference.txt",
          "x-content-type-options": "nosniff",
        },
      });
    },
  });
  try {
    const proxy = createProxy(`http://127.0.0.1:${server.port}`);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([0, 1]));
        controller.enqueue(new Uint8Array([254, 255]));
        controller.close();
      },
    });
    const answer = await proxy(
      new Request("http://localhost/api/artifacts/a/files", {
        method: "POST",
        body: stream,
      }),
    );
    expect(answer.status).toBe(200);
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(
      new Uint8Array([0, 1, 254, 255]),
    );
    expect(answer.headers.get("content-disposition")).toBe(
      "attachment; filename=reference.txt",
    );
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
  } finally {
    server.stop(true);
  }
});

test("an interrupted request is not forwarded", async () => {
  const proxy = createProxy("http://127.0.0.1:1");
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.error(new Error("interrupted"));
    },
  });
  const answer = await proxy(
    new Request("http://localhost/api/artifacts/a/files", {
      method: "POST",
      body: stream,
    }),
  );
  expect(answer.status).toBe(502);
});
