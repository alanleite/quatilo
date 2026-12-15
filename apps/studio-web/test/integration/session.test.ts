// The session's handling on the fake, with an in-memory storage (FR-001, FR-002).
import { expect, test } from "bun:test";
import {
  guarded,
  sessionKey,
  sessionStore,
  signIn,
  signOut,
} from "../../src/adapters/page/session.ts";
import { apiRefusal, isApiRefusal, unreachable } from "../../src/domain/api.ts";
import type { StudioApi } from "../../src/ports.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";
import { password } from "../../src/testing/workspace.ts";

function memory() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

test("a sign-in is kept, and read back until it expires", async () => {
  const storage = memory();
  const store = sessionStore(storage, () => Date.parse("2026-12-08T00:00:00Z"));
  const answer = await signIn(createFakeStudioApi(), store, "ana", password);
  expect("kind" in answer).toBe(false);
  expect(store.read()?.username).toBe("ana");
  const later = sessionStore(storage, () => Date.parse("3000-01-01T00:00:00Z"));
  expect(later.read()).toBeNull();
  expect(storage.items.has(sessionKey)).toBe(false);
});

test("a stored value that cannot be read is dropped", () => {
  const storage = memory();
  storage.setItem(sessionKey, "{not json");
  expect(sessionStore(storage, () => 0).read()).toBeNull();
  storage.setItem(sessionKey, JSON.stringify({ token: 1 }));
  expect(sessionStore(storage, () => 0).read()).toBeNull();
  expect(storage.items.size).toBe(0);
});

test("a wrong password and an unreachable Studio are told apart, and nothing is kept", async () => {
  const storage = memory();
  const store = sessionStore(storage, () => 0);
  expect(
    await signIn(createFakeStudioApi(), store, "ana", "wrong-password"),
  ).toEqual({
    kind: "refused",
    text: "The username or password is wrong.",
  });
  const away: StudioApi = {
    ...createFakeStudioApi(),
    signIn: async () => unreachable(),
  };
  expect(await signIn(away, store, "ana", password)).toEqual({
    kind: "refused",
    text: "Studio does not answer. Check that Quatilo is running.",
  });
  expect(storage.items.size).toBe(0);
});

test("signing out clears the storage", async () => {
  const storage = memory();
  const store = sessionStore(storage, () => 0);
  const api = createFakeStudioApi();
  const session = await signIn(api, store, "ana", password);
  if ("kind" in session) throw new Error("sign-in");
  expect(storage.items.size).toBe(1);
  expect(
    await signOut(
      { ...api, signOut: async () => unreachable() },
      store,
      session.token,
    ),
  ).toBe(false);
  expect(store.read()).not.toBeNull();
  expect(await signOut(api, store, session.token)).toBe(true);
  expect(store.read()).toBeNull();
  expect(isApiRefusal(await api.flows(session.token))).toBe(true);
  store.write(session);
  expect(await signOut(api, store, session.token)).toBe(true);
  expect(store.read()).toBeNull();
});

test("a later unauthenticated answer forgets the session and signs the page out; other refusals do not", async () => {
  const storage = memory();
  const store = sessionStore(storage, () => 0);
  const fake = createFakeStudioApi();
  const session = await signIn(fake, store, "ana", password);
  if ("kind" in session) throw new Error("sign-in");
  let signedOut = 0;
  const forgetting: StudioApi = {
    ...fake,
    step: async () => apiRefusal(404, "not-found", "x"),
  };
  const api = guarded(forgetting, store, () => {
    signedOut += 1;
  });
  expect(isApiRefusal(await api.step(session.token, "r", "s"))).toBe(true);
  expect(signedOut).toBe(0);
  expect(store.read()).not.toBeNull();
  const answer = await api.artifacts("an-expired-token");
  expect(isApiRefusal(answer) && answer.code).toBe("unauthenticated");
  expect(signedOut).toBe(1);
  expect(store.read()).toBeNull();
  const events = [];
  for await (const e of api.updates(
    "an-expired-token",
    "a",
    new AbortController().signal,
  ))
    events.push(e);
  expect(signedOut).toBe(2);
});

test("an unauthenticated version-file read ends the session", async () => {
  const store = sessionStore(memory(), () => 0);
  const fake = createFakeStudioApi();
  const session = await signIn(fake, store, "ana", password);
  if ("kind" in session) throw new Error("sign-in");
  let signedOut = 0;
  const api = guarded(fake, store, () => {
    signedOut++;
  });
  await api.versionFile("expired", "run", "step", 1, "spec.md");
  expect(signedOut).toBe(1);
  expect(store.read()).toBeNull();
});

test("a closed stream checks the session, but a transient failure does not sign out", async () => {
  for (const stream of ["updates", "artifactEventStream"] as const) {
    const storage = memory();
    const store = sessionStore(storage, () => 0);
    const fake = createFakeStudioApi();
    const session = await signIn(fake, store, "ana", password);
    if ("kind" in session) throw new Error("sign-in");
    let signedOut = 0;
    let invalid = false;
    const api = guarded(
      {
        ...fake,
        flows: async () =>
          invalid ? apiRefusal(401, "unauthenticated", "ended") : unreachable(),
        updates: () => ({ async *[Symbol.asyncIterator]() {} }),
        artifactEventStream: () => ({ async *[Symbol.asyncIterator]() {} }),
      },
      store,
      () => {
        signedOut += 1;
      },
    );
    const consume = async () => {
      const signal = new AbortController().signal;
      const events =
        stream === "updates"
          ? api.updates(session.token, "a", signal)
          : api.artifactEventStream(session.token, "a", "0", signal);
      for await (const _event of events) {
      }
    };
    await consume();
    expect(store.read()).not.toBeNull();
    expect(signedOut).toBe(0);
    invalid = true;
    await consume();
    expect(store.read()).toBeNull();
    expect(signedOut).toBe(1);
  }
});

test("an expired local session returns to sign-in when either stream closes", async () => {
  for (const stream of ["updates", "artifactEventStream"] as const) {
    const storage = memory();
    let now = 0;
    const store = sessionStore(storage, () => now);
    const fake = createFakeStudioApi();
    const session = await signIn(fake, store, "ana", password);
    if ("kind" in session) throw new Error("sign-in");
    let signedOut = 0;
    let close = () => {};
    const closed = new Promise<void>((resolve) => {
      close = resolve;
    });
    const api = guarded(
      {
        ...fake,
        updates: () => ({
          async *[Symbol.asyncIterator]() {
            await closed;
            if (store.read()) yield "open" as const;
          },
        }),
        artifactEventStream: () => ({
          async *[Symbol.asyncIterator]() {
            await closed;
            if (store.read()) yield unreachable();
          },
        }),
      },
      store,
      () => {
        signedOut += 1;
      },
    );
    const signal = new AbortController().signal;
    const reader = (
      stream === "updates"
        ? api.updates(session.token, "a", signal)
        : api.artifactEventStream(session.token, "a", "0", signal)
    )[Symbol.asyncIterator]();
    const pending = reader.next();
    now = Date.parse(session.expiresAt);
    close();
    expect((await pending).done).toBe(true);
    expect(signedOut).toBe(1);
    expect(store.read()).toBeNull();
  }
});
