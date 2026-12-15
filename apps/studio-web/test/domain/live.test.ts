import { expect, test } from "bun:test";
import {
  type Live,
  liveLabel,
  liveStart,
  liveStep,
  retryWait,
  staleAfterMs,
} from "../../src/domain/live.ts";

const run = (live: Live, events: [Parameters<typeof liveStep>[1], number][]) =>
  events.reduce<{ live: Live; reconnects: number }>(
    (s, [event, at]) => {
      const next = liveStep(s.live, event, at);
      return {
        live: next.live,
        reconnects: s.reconnects + (next.reconnect ? 1 : 0),
      };
    },
    { live, reconnects: 0 },
  );

test("an open stream is live, and keep-alives keep it live", () => {
  const s = run(liveStart(0), [
    [{ kind: "open" }, 100],
    [{ kind: "tick" }, 10_000],
    [{ kind: "message" }, 15_000],
    [{ kind: "tick" }, 50_000],
  ]);
  expect(s.live.phase).toBe("live");
  expect(s.reconnects).toBe(0);
  expect(liveLabel(s.live, 50_000)).toEqual({ tone: "ok", text: "Live" });
});

test("46 seconds of silence after a message is stale: the page says so and reconnects (CI-004)", () => {
  expect(staleAfterMs).toBe(45_000);
  const s = run(liveStart(0), [
    [{ kind: "message" }, 1_000],
    [{ kind: "tick" }, 47_000],
  ]);
  expect(s.live.phase).toBe("stale");
  expect(s.reconnects).toBe(1);
  expect(liveLabel(s.live, 47_000)).toEqual({
    tone: "warn",
    text: "No updates for 46 s · reconnecting",
  });
  expect(liveLabel(s.live, 1_000 + 125_000).text).toBe(
    "No updates for 2 min 5 s · reconnecting",
  );
});

test("a closed stream waits longer before each retry, up to 30 s", () => {
  expect([1, 2, 3, 4, 5, 6, 7].map(retryWait)).toEqual([
    1000, 2000, 4000, 8000, 16_000, 30_000, 30_000,
  ]);
  const closed = run(liveStart(0), [[{ kind: "closed" }, 0]]);
  expect(closed.live.phase).toBe("lost");
  expect(closed.live.retryAt).toBe(1000);
  expect(liveLabel(closed.live, 0)).toEqual({
    tone: "bad",
    text: "No connection · trying again",
  });
  const early = liveStep(closed.live, { kind: "tick" }, 500);
  expect(early.reconnect).toBe(false);
  const due = liveStep(closed.live, { kind: "tick" }, 1000);
  expect(due.reconnect).toBe(true);
  const again = liveStep(due.live, { kind: "closed" }, 1100);
  expect(again.live.retryAt).toBe(1100 + 2000);
});

test("a stream that never opens is retried after the silence limit", () => {
  const s = run(liveStart(0), [[{ kind: "tick" }, staleAfterMs + 1]]);
  expect(s.reconnects).toBe(1);
  expect(liveLabel(s.live, 0)).toEqual({ tone: "warn", text: "Connecting…" });
});

test("hearing the stream again after a loss is live with no retries", () => {
  const s = run(liveStart(0), [
    [{ kind: "message" }, 0],
    [{ kind: "closed" }, 1_000],
    [{ kind: "open" }, 3_000],
  ]);
  expect(s.live).toMatchObject({
    phase: "live",
    retries: 0,
    retryAt: null,
    since: 3_000,
  });
  const lost = run(liveStart(0), [
    [{ kind: "message" }, 0],
    [{ kind: "closed" }, 1_000],
  ]);
  expect(liveLabel(lost.live, 5_000)).toEqual({
    tone: "bad",
    text: "No updates for 5 s · no connection, trying again",
  });
});
