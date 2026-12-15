import { afterAll, expect, test } from "bun:test";
import { admin, recreate } from "./setup.ts";
import {
  fixtureWorkspace,
  removeFolder,
  startStudio,
  waitFor,
} from "./studio-process.ts";

const workspace = fixtureWorkspace();
const sql = admin();
let studio: Awaited<ReturnType<typeof startStudio>> | undefined;

afterAll(async () => {
  await studio?.stop();
  removeFolder(workspace);
});

test("one collection stream signals changes and closes after token revocation", async () => {
  await recreate();
  studio = await startStudio(workspace);
  await studio.signIn("ana");
  const abort = new AbortController();
  const response = await fetch(`${studio.base}/v1/artifacts/updates`, {
    headers: { authorization: `Bearer ${studio.tokens.get("ana")}` },
    signal: abort.signal,
  });
  expect(response.status).toBe(200);
  const reader = response.body?.getReader();
  if (reader === undefined) throw new Error("missing stream body");
  const ready = await reader.read();
  expect(new TextDecoder().decode(ready.value)).toContain("event: ready");
  const before = await studio.call("GET", "/v1/artifacts", "ana");
  const started = await studio.call("POST", "/flow-runs", "ana", {
    flow: "idea",
  });
  expect(started.status).toBe(201);
  const changed = await Promise.race([
    reader.read(),
    Bun.sleep(3000).then(() => ({ value: undefined })),
  ]);
  const signal = new TextDecoder().decode(changed.value);
  expect(signal).toContain("event: changed");
  expect(before.body.artifacts).toEqual([]);
  expect(signal).not.toContain(started.body.artifact as string);
  const after = await studio.call("GET", "/v1/artifacts", "ana");
  expect(after.body.artifacts).toHaveLength(1);
  const mine = await studio.call(
    "GET",
    "/v1/artifacts?flow=idea&step=describe&needsMe=true",
    "ana",
  );
  expect(mine.body.artifacts).toHaveLength(1);
  abort.abort();
  const another = await studio.call("POST", "/flow-runs", "ana", {
    flow: "idea",
  });
  expect(another.status).toBe(201);
  const otherStep = `/flow-runs/${another.body.flowRun}/steps/describe`;
  const revision = async () => {
    const [row] = await sql<{ revision: string }[]>`
      select revision from quatilo.artifact_collection_revision`;
    return Number(row?.revision);
  };
  let previous = await revision();
  expect(
    (
      await studio.call("PUT", `${otherStep}/inputs/idea`, "ana", {
        version: 1,
        value: "An idea",
      })
    ).status,
  ).toBe(204);
  expect(await revision()).toBe(++previous);
  expect(
    (
      await studio.call("POST", `${otherStep}/comments`, "ana", {
        version: 1,
        field: "idea",
        text: "A comment",
      })
    ).status,
  ).toBe(201);
  expect(await revision()).toBe(++previous);
  expect(
    (
      await studio.call("POST", `${otherStep}/reactions`, "ana", {
        version: 1,
        reaction: "request-revision",
      })
    ).status,
  ).toBe(201);
  expect(await revision()).toBe(++previous);
  const reconnectAbort = new AbortController();
  const reconnected = await fetch(`${studio.base}/v1/artifacts/updates`, {
    headers: { authorization: `Bearer ${studio.tokens.get("ana")}` },
    signal: reconnectAbort.signal,
  });
  const nextReader = reconnected.body?.getReader();
  if (nextReader === undefined) throw new Error("missing reconnected stream");
  expect(new TextDecoder().decode((await nextReader.read()).value)).toContain(
    "event: ready",
  );
  const refreshed = await studio.call("GET", "/v1/artifacts", "ana");
  expect(refreshed.body.artifacts).toHaveLength(2);
  let releaseList = () => {};
  let listLocked = () => {};
  const listGate = new Promise<void>((resolve) => {
    releaseList = resolve;
  });
  const listReady = new Promise<void>((resolve) => {
    listLocked = resolve;
  });
  const blockedListWriter = sql.begin(async (tx) => {
    await tx`lock table quatilo.artifacts in access exclusive mode`;
    listLocked();
    await listGate;
    await tx`insert into quatilo.artifacts (id, created_by, created_at)
      values ('00000000-0000-4000-8000-000000000099', 'ana', now())`;
    await tx`update quatilo.artifact_collection_revision set revision = revision + 1`;
  });
  await listReady;
  const pendingList = studio.call("GET", "/v1/artifacts", "ana");
  try {
    await waitFor(
      async () =>
        (
          await sql<{ count: string }[]>`
        select count(*)::text as count from pg_locks
        where not granted and relation = 'quatilo.artifacts'::regclass`
        )[0]?.count,
      (count) => Number(count) > 0,
    );
  } finally {
    releaseList();
  }
  await blockedListWriter;
  expect((await pendingList).status).toBe(200);
  expect(new TextDecoder().decode((await nextReader.read()).value)).toContain(
    "event: changed",
  );
  expect(
    (await studio.call("GET", "/v1/artifacts", "ana")).body.artifacts,
  ).toHaveLength(3);
  await sql`update quatilo.artifact_collection_revision set revision = revision + 2`;
  expect(new TextDecoder().decode((await nextReader.read()).value)).toContain(
    "event: changed",
  );
  const pending = nextReader.read();
  const duplicate = await Promise.race([
    pending.then(() => true),
    Bun.sleep(1200).then(() => false),
  ]);
  expect(duplicate).toBe(false);
  let releaseRevision = () => {};
  let revisionLocked = () => {};
  const revisionGate = new Promise<void>((resolve) => {
    releaseRevision = resolve;
  });
  const revisionReady = new Promise<void>((resolve) => {
    revisionLocked = resolve;
  });
  const blockedRevisionWriter = sql.begin(async (tx) => {
    await tx`lock table quatilo.artifact_collection_revision in access exclusive mode`;
    await tx`update quatilo.artifact_collection_revision set revision = revision + 1`;
    revisionLocked();
    await revisionGate;
  });
  await revisionReady;
  try {
    await waitFor(
      async () =>
        (
          await sql<{ count: string }[]>`
        select count(*)::text as count from pg_locks
        where not granted and relation = 'quatilo.artifact_collection_revision'::regclass`
        )[0]?.count,
      (count) => Number(count) > 0,
    );
    expect(
      (await studio.changePassword("ana", "another-long-password")).code,
    ).toBe(0);
  } finally {
    releaseRevision();
  }
  await blockedRevisionWriter;
  const closed = await Promise.race([
    pending,
    Bun.sleep(3000).then(() => ({ done: false })),
  ]);
  expect(closed.done).toBe(true);
  reconnectAbort.abort();

  const signed = await studio.call("POST", "/sessions", null, {
    username: "ana",
    password: "another-long-password",
  });
  expect(signed.status).toBe(201);
  const expiringAbort = new AbortController();
  const expiring = await fetch(`${studio.base}/v1/artifacts/updates`, {
    headers: { authorization: `Bearer ${signed.body.token}` },
    signal: expiringAbort.signal,
  });
  const expiringReader = expiring.body?.getReader();
  if (expiringReader === undefined) throw new Error("missing expiring stream");
  expect(
    new TextDecoder().decode((await expiringReader.read()).value),
  ).toContain("event: ready");
  await sql`update quatilo.session_tokens set expires_at = now() - interval '1 second'`;
  const expired = await Promise.race([
    expiringReader.read(),
    Bun.sleep(3000).then(() => ({ done: false })),
  ]);
  expect(expired.done).toBe(true);
  expiringAbort.abort();
}, 20_000);
