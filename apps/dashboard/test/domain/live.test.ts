import { describe, expect, test } from "bun:test";
import {
  heartbeatMs,
  knownUntil,
  type Live,
  liveLabel,
  liveStart,
  liveStep,
  staleAfterMs,
} from "../../src/domain/live.ts";

const t0 = 1_000_000;
const run = (
  start: Live,
  events: readonly [Parameters<typeof liveStep>[1], number][],
) =>
  events.reduce(
    (state, [event, at]) => {
      const step = liveStep(state.live, event, at);
      return {
        live: step.live,
        reconnects: state.reconnects + Number(step.reconnect),
      };
    },
    { live: start, reconnects: 0 },
  );

describe("the page's live state", () => {
  test("the bug: a stream that opens, sends a board and goes silent without an error is not live after the stale window", () => {
    const { live, reconnects } = run(liveStart(t0), [
      [{ kind: "open" }, t0 + 50],
      [{ kind: "message" }, t0 + 60],
      [{ kind: "tick" }, t0 + 60 + staleAfterMs + 1],
    ]);
    expect(live.phase).toBe("stale");
    expect(reconnects).toBe(1);
    const label = liveLabel(live, t0 + 60 + staleAfterMs + 1);
    expect(label.tone).toBe("warn");
    expect(label.text).toContain("no updates for 15 s");
    expect(knownUntil(live, t0 + 60 + staleAfterMs + 1)).toBe(t0 + 60);
  });

  test("heartbeats keep a quiet stream live, and the stale window is three heartbeats", () => {
    expect(staleAfterMs).toBe(3 * heartbeatMs);
    const { live, reconnects } = run(liveStart(t0), [
      [{ kind: "open" }, t0],
      [{ kind: "message" }, t0 + heartbeatMs],
      [{ kind: "message" }, t0 + 2 * heartbeatMs],
      [{ kind: "tick" }, t0 + 2 * heartbeatMs + staleAfterMs],
    ]);
    expect(live.phase).toBe("live");
    expect(reconnects).toBe(0);
    expect(liveLabel(live, t0 + 30_000)).toEqual({
      tone: "ok",
      text: "live",
    });
    expect(knownUntil(live, t0 + 30_000)).toBe(t0 + 30_000);
  });

  test("a reconnect that sends a board is live again and forgets its retries", () => {
    const stale = run(liveStart(t0), [
      [{ kind: "message" }, t0],
      [{ kind: "tick" }, t0 + staleAfterMs + 1],
    ]).live;
    const back = run(stale, [
      [{ kind: "open" }, t0 + staleAfterMs + 200],
      [{ kind: "message" }, t0 + staleAfterMs + 300],
    ]).live;
    expect(back.phase).toBe("live");
    expect(back.retries).toBe(0);
  });

  test("a stream the browser closed for good retries with a growing wait, up to 30 s", () => {
    let live = liveStart(t0);
    const waits: number[] = [];
    let at = t0;
    for (let i = 0; i < 7; i++) {
      live = liveStep(live, { kind: "error", closed: true }, at).live;
      expect(live.phase).toBe("lost");
      waits.push((live.retryAt ?? 0) - at);
      expect(
        liveStep(live, { kind: "tick" }, (live.retryAt ?? 0) - 1).reconnect,
      ).toBe(false);
      const step = liveStep(live, { kind: "tick" }, live.retryAt ?? 0);
      expect(step.reconnect).toBe(true);
      live = step.live;
      at = (live.since ?? at) + 10;
    }
    expect(waits).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
    expect(
      liveLabel(
        liveStep(liveStart(t0), { kind: "error", closed: true }, t0).live,
        t0,
      ).tone,
    ).toBe("bad");
  });

  test("a stream the browser keeps retrying by itself is lost, and is replaced when it stays down past the stale window", () => {
    const lost = run(liveStart(t0), [
      [{ kind: "message" }, t0],
      [{ kind: "error", closed: false }, t0 + 1000],
    ]);
    expect(lost.live.phase).toBe("lost");
    expect(liveLabel(lost.live, t0 + 3000).text).toContain(
      "no updates for 3 s",
    );
    expect(
      liveStep(lost.live, { kind: "tick" }, t0 + 1000 + staleAfterMs).reconnect,
    ).toBe(false);
    expect(
      liveStep(lost.live, { kind: "tick" }, t0 + 1001 + staleAfterMs).reconnect,
    ).toBe(true);
  });

  test("a first connection that never opens is replaced too, and says it is still connecting", () => {
    const start = liveStart(t0);
    expect(liveLabel(start, t0).text).toBe("connecting…");
    expect(liveStep(start, { kind: "tick" }, t0 + staleAfterMs).reconnect).toBe(
      false,
    );
    const step = liveStep(start, { kind: "tick" }, t0 + staleAfterMs + 1);
    expect(step.reconnect).toBe(true);
    expect(step.live.phase).toBe("connecting");
    expect(knownUntil(step.live, t0 + 20_000)).toBe(t0 + 20_000);
  });
});
