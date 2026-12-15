// The versioned lists' sequences on the fake (specs/070-studio-web-parity):
// Home lists exactly what Studio says needs the person (CI-001), with bounded
// reads, and the artifacts list pages with one "Changed since" instant and
// keeps its rows when a read is refused.
import { expect, test } from "bun:test";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import {
  firstPage,
  listStart,
  nextPage,
  readHome,
  settle,
} from "../../src/adapters/page/list.ts";
import {
  type ApiRefusal,
  apiRefusal,
  isApiRefusal,
  type ListQuery,
} from "../../src/domain/api.ts";
import { allActive } from "../../src/domain/artifact-list.ts";
import type { StudioApi } from "../../src/ports.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";
import { password } from "../../src/testing/workspace.ts";

const ok = <T>(value: T | ApiRefusal): T => {
  if (isApiRefusal(value)) throw new Error(`${value.code} ${value.message}`);
  return value;
};

/** The fake, counting the calls Home makes. */
function counted() {
  const api = createFakeStudioApi();
  const calls = { list: [] as ListQuery[], steps: 0, activity: 0 };
  const spied: StudioApi = {
    ...api,
    artifactList: (token, query) => {
      calls.list.push(query);
      return api.artifactList(token, query);
    },
    step: (...args) => {
      calls.steps += 1;
      return api.step(...args);
    },
    artifactEvents: (...args) => {
      calls.activity += 1;
      return api.artifactEvents(...args);
    },
  };
  return { api: spied, calls };
}

test("Home's waiting work is exactly what Studio lists as needing the person (CI-001)", async () => {
  const { api, calls } = counted();
  const ana = ok(await api.signIn("ana", password)).token;
  const reacted = ok(await api.startFlowRun(ana, "pair", null));
  const waiting = ok(await api.startFlowRun(ana, "pair", null));
  ok(await api.react(ana, reacted.flowRun, "agree", 1, "approve", 0));
  calls.steps = 0;
  const home = ok(await readHome(api, ana));
  expect(home.waiting.map((a) => a.id)).toEqual([waiting.artifact]);
  expect(home.active.map((a) => a.id).toSorted()).toEqual(
    [reacted.artifact, waiting.artifact].toSorted(),
  );
  expect(home.reads.map((r) => r.candidate.artifact)).toEqual([
    waiting.artifact,
  ]);
  expect(calls.steps).toBe(1);
  expect(calls.activity).toBe(1);
  expect(calls.list.filter((q) => q.needsMe === true)).toHaveLength(1);
});

test("Home reads at most five pages of each list and says more remain", async () => {
  const { api, calls } = counted();
  const ana = ok(await api.signIn("ana", password)).token;
  const small: StudioApi = {
    ...api,
    artifactList: (token, query) =>
      api.artifactList(token, { ...query, limit: 1 }),
  };
  for (let i = 0; i < 7; i += 1)
    ok(await small.startFlowRun(ana, "pair", null));
  calls.list.length = 0;
  const home = ok(await readHome(small, ana));
  expect(home.waiting).toHaveLength(5);
  expect(home.moreWaiting).toBe(true);
  expect(home.active).toHaveLength(5);
  expect(home.moreActive).toBe(true);
  expect(calls.list).toHaveLength(11);
  expect(home.stopped).toEqual([]);
});

test("Home answers a refused list as its refusal", async () => {
  const api = createFakeStudioApi();
  const ana = ok(await api.signIn("ana", password)).token;
  const refusing: StudioApi = {
    ...api,
    artifactList: async () =>
      apiRefusal(0, "unreachable", "Studio does not answer"),
  };
  const answer = await readHome(refusing, ana);
  expect(isApiRefusal(answer) && answer.code).toBe("unreachable");
});

test("Home answers a refused stopped execution read as its refusal", async () => {
  const api = createFakeStudioApi();
  const token = ok(await api.signIn("ana", password)).token;
  const { artifact } = ok(await api.startFlowRun(token, "pair", null));
  const refusing: StudioApi = {
    ...api,
    artifactList: async (session, query) => {
      const answer = await api.artifactList(session, query);
      if (isApiRefusal(answer)) return answer;
      return {
        ...answer,
        artifacts: answer.artifacts.map((item) =>
          item.id === artifact
            ? {
                ...item,
                stoppedExecutions: [
                  { executionRun: "run", kind: "stopped", reason: "Stopped" },
                ],
              }
            : item,
        ),
      };
    },
    artifact: async () =>
      apiRefusal(0, "unreachable", "Studio does not answer"),
  };
  const answer = await readHome(refusing, token);
  expect(isApiRefusal(answer) && answer.code).toBe("unreachable");
});

test("Load more keeps the first page's Changed since instant and adds no repeat", async () => {
  const { api, calls } = counted();
  const ana = ok(await api.signIn("ana", password)).token;
  for (let i = 0; i < 3; i += 1) ok(await api.startFlowRun(ana, "pair", null));
  const paged: StudioApi = {
    ...api,
    artifactList: (token, query) =>
      api.artifactList(token, { ...query, limit: 2 }),
  };
  const filters = { ...allActive, changed: "7d" as const };
  const first = await firstPage(
    paged,
    ana,
    listStart(filters),
    Date.UTC(1970, 0, 2),
  );
  expect(first.rows).toHaveLength(2);
  expect(first.since).toBe("1969-12-26T00:00:00.000Z");
  const more = await nextPage(paged, ana, first, Date.UTC(2030, 0, 1));
  expect(more.rows).toHaveLength(3);
  expect(new Set(more.rows?.map((a) => a.id)).size).toBe(3);
  expect(more.pages).toBe(2);
  expect(more.cursor).toBeNull();
  expect(calls.list.map((q) => q.updatedSince)).toEqual([
    "1969-12-26T00:00:00.000Z",
    "1969-12-26T00:00:00.000Z",
  ]);
});

test("a refused continuation starts again from the first page once; a refused first page keeps the rows", async () => {
  const api = createFakeStudioApi();
  const ana = ok(await api.signIn("ana", password)).token;
  for (let i = 0; i < 3; i += 1) ok(await api.startFlowRun(ana, "pair", null));
  const shown = await firstPage(api, ana, listStart(allActive), 0);
  const state = { ...shown, cursor: "stale", pages: 2 };
  const restarted = await nextPage(api, ana, state, 0);
  expect(restarted.pages).toBe(1);
  expect(restarted.refusal).toBeNull();
  let reads = 0;
  const refusing: StudioApi = {
    ...api,
    artifactList: async () => {
      reads += 1;
      return apiRefusal(400, "invalid-request", "invalid list query");
    },
  };
  const kept = await nextPage(refusing, ana, state, 0);
  expect(reads).toBe(2);
  expect(kept.rows).toEqual(shown.rows);
  expect(kept.refusal?.code).toBe("invalid-request");
  const unreachable = await nextPage(
    { ...api, artifactList: async () => apiRefusal(0, "unreachable", "down") },
    ana,
    state,
    0,
  );
  expect(unreachable.rows).toEqual(shown.rows);
  expect(unreachable.refusal?.code).toBe("unreachable");
});

test("a signal no first page covered keeps the list's notice, whichever read finishes last (CI-002)", async () => {
  const api = createFakeStudioApi();
  const ana = ok(await api.signIn("ana", password)).token;
  const shown = await firstPage(api, ana, listStart(allActive), 0);
  // Two pages shown, Load more in flight, a signal arrives: the notice stays.
  const more = settle({ ...shown, pages: 3 }, "more", 0, {
    signals: 1,
    covered: 0,
  });
  expect(more.state.changed).toBe(true);
  expect(more.covered).toBe(0);
  // One page shown, a signal starts a reread, Load more replaces it: the notice shows.
  const replaced = settle({ ...shown, pages: 2 }, "more", 1, {
    signals: 1,
    covered: 0,
  });
  expect(replaced.state.changed).toBe(true);
  // Load more that started again from the first page covers what it started after.
  const restarted = settle({ ...shown, pages: 1 }, "more", 1, {
    signals: 1,
    covered: 0,
  });
  expect([restarted.state.changed, restarted.covered]).toEqual([false, 1]);
  // A first page that started after the signal covers it.
  const read = settle(shown, "first", 1, { signals: 1, covered: 0 });
  expect([read.state.changed, read.covered]).toEqual([false, 1]);
  // A signal during that first page leaves the notice on.
  const during = settle(shown, "first", 1, { signals: 2, covered: 0 });
  expect(during.state.changed).toBe(true);
  // A refused first page covers nothing.
  const refused = settle(
    { ...shown, refusal: apiRefusal(0, "unreachable", "down") },
    "first",
    1,
    { signals: 1, covered: 0 },
  );
  expect([refused.state.changed, refused.covered]).toEqual([true, 0]);
});

test("over HTTP, a version file downloads with the token and its encoded path, and the collection stream's ready opens it", async () => {
  const seen: { url: string; authorization: string | null }[] = [];
  const api = createHttpStudioApi("http://studio", async (url, init) => {
    seen.push({
      url,
      authorization: new Headers(init?.headers).get("authorization"),
    });
    if (url.endsWith("/v1/artifacts/updates"))
      return new Response(
        ": hi\n\nevent: ready\ndata:\n\nevent: changed\ndata:\n\n",
        { headers: { "content-type": "text/event-stream" } },
      );
    if (url.includes("missing"))
      return Response.json(
        { error: { code: "not-found", message: "no file" } },
        { status: 404 },
      );
    return new Response("# Notes", {
      headers: { "content-type": "text/markdown" },
    });
  });
  const blob = ok(
    await api.downloadVersionFile("t", "run 1", "ask", 2, "notes/a b.md"),
  );
  expect(await blob.text()).toBe("# Notes");
  expect(seen[0]).toEqual({
    url: "http://studio/flow-runs/run%201/steps/ask/versions/2/files/notes/a%20b.md",
    authorization: "Bearer t",
  });
  const refused = await api.downloadVersionFile("t", "r", "ask", 1, "missing");
  expect(isApiRefusal(refused) && refused.code).toBe("not-found");
  const events: unknown[] = [];
  for await (const event of api.listUpdates("t", new AbortController().signal))
    events.push(event);
  expect(events).toEqual(["alive", "open", "changed"]);
  expect(seen.at(-1)?.authorization).toBe("Bearer t");
});
