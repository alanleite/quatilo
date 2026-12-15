import { expect, test } from "bun:test";
import { followArtifactEvents } from "../../src/adapters/page/follow-events.ts";
import { type ArtifactEvent, unreachable } from "../../src/domain/api.ts";
import {
  type EventState,
  executionProgress,
} from "../../src/domain/artifact-events.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";

test("history and reconnect apply each event once and resume from the last applied position", async () => {
  const first: ArtifactEvent = {
    position: "1",
    type: "flow-run.started",
    time: "now",
    artifact: "a",
  };
  const second: ArtifactEvent = {
    position: "2",
    type: "step.finished",
    time: "now",
    artifact: "a",
  };
  const abort = new AbortController();
  const cursors: string[] = [];
  const states: EventState[] = [];
  const api = {
    ...createFakeStudioApi(),
    artifactEvents: async () => ({ events: [first], position: "1" }),
    artifactEventStream: (
      _token: string,
      _artifact: string,
      after: string,
    ) => ({
      async *[Symbol.asyncIterator]() {
        cursors.push(after);
        if (cursors.length === 1) yield first;
        else {
          yield second;
          abort.abort();
        }
      },
    }),
  };
  await followArtifactEvents(
    api,
    "token",
    "a",
    abort.signal,
    (state) => states.push(state),
    async () => {},
  );
  expect(cursors).toEqual(["1", "1"]);
  expect(states.at(-1)?.events).toEqual([first, second]);
  expect(states.at(-1)?.position).toBe("2");
});

test("a streamed step updates the execution summary without duplicating history", async () => {
  const start: ArtifactEvent = {
    position: "1",
    type: "execution-run.started",
    time: "now",
    artifact: "a",
    executionRun: "run",
    execution: { name: "Build" },
  };
  const step: ArtifactEvent = {
    position: "2",
    type: "execution-step.started",
    time: "now",
    artifact: "a",
    executionRun: "run",
    step: "test",
    start: 1,
  };
  const abort = new AbortController();
  const states: EventState[] = [];
  const api = {
    ...createFakeStudioApi(),
    artifactEvents: async () => ({ events: [start], position: "1" }),
    artifactEventStream: () => ({
      async *[Symbol.asyncIterator]() {
        yield start;
        yield step;
        abort.abort();
      },
    }),
  };
  await followArtifactEvents(
    api,
    "token",
    "a",
    abort.signal,
    (state) => states.push(state),
    async () => {},
  );
  expect(states.at(-1)?.events).toEqual([start, step]);
  expect(
    executionProgress(states.at(-1)?.events ?? [])[0]?.steps,
  ).toMatchObject([{ name: "test", attempt: 1, status: "started" }]);
});

test("a temporary failure to read history is retried", async () => {
  const abort = new AbortController();
  let calls = 0;
  const statuses: string[] = [];
  const api = {
    ...createFakeStudioApi(),
    artifactEvents: async () => {
      calls++;
      return calls === 1 ? unreachable() : { events: [], position: "0" };
    },
    artifactEventStream: () => ({
      async *[Symbol.asyncIterator]() {
        abort.abort();
        yield {
          position: "1",
          type: "step.finished",
          time: "now",
          artifact: "a",
        };
      },
    }),
  };
  await followArtifactEvents(
    api,
    "token",
    "a",
    abort.signal,
    (_state, status) => statuses.push(status),
    async () => {},
  );
  expect(calls).toBe(2);
  expect(statuses).toEqual(["Activity disconnected; reconnecting…", ""]);
});
