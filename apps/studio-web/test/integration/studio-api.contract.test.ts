// The StudioApi contract on the HTTP adapter, against Studio running on the
// development database (T013).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { connect } from "node:net";
import postgres from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { newOperationId } from "../../src/adapters/page/operation-id.ts";
import { createProxy } from "../../src/adapters/proxy.ts";
import { isApiRefusal } from "../../src/domain/api.ts";
import type { StudioApi } from "../../src/ports.ts";
import {
  previewFile,
  studioApiContract,
} from "../../src/testing/studio-api.contract.ts";
import { password } from "../../src/testing/workspace.ts";
import { startStudio } from "./studio.ts";

let api: StudioApi;
let proxyApi: StudioApi;
let proxyRequest: (request: Request) => Promise<Response>;
let studioBase = "";
let stop = async () => {};

beforeAll(async () => {
  const studio = await startStudio();
  studioBase = studio.base;
  stop = studio.stop;
  api = createHttpStudioApi(studio.base);
  const proxy = createProxy(studio.base);
  proxyRequest = proxy;
  proxyApi = createHttpStudioApi("http://localhost/api", (url, init) =>
    proxy(new Request(url, init)),
  );
}, 30_000);

afterAll(() => stop());

describe("StudioApi over HTTP against Studio", () => {
  studioApiContract(
    async () => api,
    async (flowRun) => {
      const sql = postgres(databaseUrl(), { max: 1 });
      try {
        const bytes = Buffer.from(previewFile.text);
        const hash = `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;
        await sql.begin(async (tx) => {
          await tx`insert into quatilo.contents (hash, bytes, size)
          values (${hash}, ${bytes}, ${bytes.length}) on conflict do nothing`;
          await tx`insert into quatilo.version_files (flow_run, step_index, number, path, hash, size)
          values (${flowRun}, 0, 1, ${previewFile.path}, ${hash}, ${bytes.length})`;
        });
      } finally {
        await sql.end();
      }
    },
  );
});

test("binary attachment without randomUUID crosses the web proxy and downloads unchanged", async () => {
  const session = await proxyApi.signIn("ana", password);
  if (isApiRefusal(session)) throw new Error(session.message);
  const started = await proxyApi.startFlowRun(session.token, "form", null);
  if (isApiRefusal(started)) throw new Error(started.message);
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 255]);
  const randomUUID = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
  Object.defineProperty(crypto, "randomUUID", {
    configurable: true,
    value: undefined,
  });
  let operationId: string;
  try {
    operationId = newOperationId();
  } finally {
    if (randomUUID) Object.defineProperty(crypto, "randomUUID", randomUUID);
    else Reflect.deleteProperty(crypto, "randomUUID");
  }
  expect(operationId).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  const attached = await proxyApi.attachFile(
    session.token,
    started.artifact,
    new File([bytes], "reference.png", { type: "image/png" }),
    operationId,
  );
  if (isApiRefusal(attached)) throw new Error(attached.message);
  const downloaded = await proxyApi.downloadFile(
    session.token,
    started.artifact,
    attached.id,
  );
  if (isApiRefusal(downloaded)) throw new Error(downloaded.message);
  expect(new Uint8Array(await downloaded.arrayBuffer())).toEqual(bytes);
  const raw = await proxyRequest(
    new Request(
      `http://localhost/api/artifacts/${started.artifact}/files/${attached.id}`,
      { headers: { authorization: `Bearer ${session.token}` } },
    ),
  );
  expect(raw.headers.get("content-disposition")).toContain("attachment;");
  expect(raw.headers.get("x-content-type-options")).toBe("nosniff");
});

test("Studio rejects unauthorized or unknown artifact uploads before the body arrives", async () => {
  const session = await api.signIn("ana", password);
  if (isApiRefusal(session)) throw new Error(session.message);
  const started = await api.startFlowRun(session.token, "form", null);
  if (isApiRefusal(started)) throw new Error(started.message);
  const studio = new URL(studioBase);
  const request = (artifact: string, token: string) =>
    new Promise<string>((resolve, reject) => {
      const socket = connect(Number(studio.port), studio.hostname);
      socket.setTimeout(5000);
      socket.on("connect", () =>
        socket.write(
          `POST /artifacts/${artifact}/files HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${token}\r\nContent-Type: multipart/form-data; boundary=test\r\nContent-Length: 1000000\r\n\r\n`,
        ),
      );
      socket.on("data", (data) => {
        socket.destroy();
        resolve(data.toString());
      });
      socket.on("timeout", () => {
        socket.destroy();
        reject(new Error("Studio waited for the upload body"));
      });
      socket.on("error", reject);
    });
  expect(await request(started.artifact, "invalid")).toMatch(/^HTTP\/1\.1 401/);
  expect(await request(crypto.randomUUID(), session.token)).toMatch(
    /^HTTP\/1\.1 404/,
  );
});

test("the upload limit is enforced on bytes through the proxy", async () => {
  const session = await proxyApi.signIn("ana", password);
  if (isApiRefusal(session)) throw new Error(session.message);
  const started = await proxyApi.startFlowRun(session.token, "form", null);
  if (isApiRefusal(started)) throw new Error(started.message);
  const bytes = new Uint8Array(10_000_000);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const accepted = await proxyApi.attachFile(
    session.token,
    started.artifact,
    new File([bytes], "limit.png", { type: "image/png" }),
    crypto.randomUUID(),
  );
  expect(isApiRefusal(accepted)).toBe(false);
  const rejected = await proxyApi.attachFile(
    session.token,
    started.artifact,
    new File([new Uint8Array(10_000_001)], "large.txt", { type: "text/plain" }),
    crypto.randomUUID(),
  );
  expect(isApiRefusal(rejected) ? rejected.code : "accepted").toBe(
    "file-too-large",
  );
  const library = await proxyApi.library(session.token, started.artifact);
  if (isApiRefusal(library)) throw new Error(library.message);
  expect(library.files).toHaveLength(1);
  expect(library.history).toHaveLength(1);
});

test("concurrent attachments cannot exceed the retained-byte limit", async () => {
  const session = await api.signIn("ana", password);
  if (isApiRefusal(session)) throw new Error(session.message);
  const started = await api.startFlowRun(session.token, "form", null);
  if (isApiRefusal(started)) throw new Error(started.message);
  for (let i = 0; i < 10; i++) {
    const bytes = new Uint8Array(9_500_000);
    bytes.set([137, 80, 78, 71, 13, 10, 26, 10, i]);
    const result = await api.attachFile(
      session.token,
      started.artifact,
      new File([bytes], `${i}.png`, { type: "image/png" }),
      crypto.randomUUID(),
    );
    if (isApiRefusal(result)) throw new Error(result.message);
  }
  const answers = await Promise.all(
    [0, 1].map((i) => {
      const bytes = new Uint8Array(3_000_000);
      bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 20 + i]);
      return api.attachFile(
        session.token,
        started.artifact,
        new File([bytes], `extra-${i}.png`, { type: "image/png" }),
        crypto.randomUUID(),
      );
    }),
  );
  expect(answers.filter(isApiRefusal).map((answer) => answer.code)).toEqual([
    "library-full",
  ]);
  const library = await api.library(session.token, started.artifact);
  if (isApiRefusal(library)) throw new Error(library.message);
  expect(library.files).toHaveLength(11);
  expect(library.files.reduce((sum, file) => sum + file.size, 0)).toBe(
    98_000_000,
  );
}, 90_000);

test("multipart upload without a length is streamed and an interrupted one leaves no file", async () => {
  const session = await proxyApi.signIn("ana", password);
  if (isApiRefusal(session)) throw new Error(session.message);
  const started = await proxyApi.startFlowRun(session.token, "form", null);
  if (isApiRefusal(started)) throw new Error(started.message);
  const form = new FormData();
  form.set("name", "chunked.txt");
  form.set("operationId", crypto.randomUUID());
  form.set(
    "file",
    new File(["chunked content"], "chunked.txt", { type: "text/plain" }),
  );
  const encoded = new Request("http://localhost/", {
    method: "POST",
    body: form,
  });
  const contentType = encoded.headers.get("content-type") as string;
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, 17));
      controller.enqueue(bytes.slice(17));
      controller.close();
    },
  });
  const path = `http://localhost/api/artifacts/${started.artifact}/files`;
  const answer = await proxyRequest(
    new Request(path, {
      method: "POST",
      headers: {
        authorization: `Bearer ${session.token}`,
        "content-type": contentType,
      },
      body: stream,
    }),
  );
  expect(answer.status).toBe(201);
  const interrupted = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, 17));
      controller.error(new Error("interrupted"));
    },
  });
  const failed = await proxyRequest(
    new Request(path, {
      method: "POST",
      headers: {
        authorization: `Bearer ${session.token}`,
        "content-type": contentType,
      },
      body: interrupted,
    }),
  );
  expect(failed.status).toBe(502);
  const library = await proxyApi.library(session.token, started.artifact);
  if (isApiRefusal(library)) throw new Error(library.message);
  expect(library.files).toHaveLength(1);
  expect(library.history).toHaveLength(1);
});
