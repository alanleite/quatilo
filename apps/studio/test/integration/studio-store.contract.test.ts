// The PostgreSQL StudioStore passes the same contract as the fake, as
// Studio's database user.
import { expect, test } from "bun:test";
import { createPostgresContentStore } from "@quatilo/content-store";
import {
  isFactWriteRefused,
  postgresFactStore,
  writeFacts,
} from "@quatilo/fact-log";
import { createPostgresStudioStore } from "../../src/adapters/postgres-studio-store.ts";
import { createPostgresArtifactEvents } from "../../src/adapters/postgres-artifact-events.ts";
import type { Flow } from "../../src/domain/flow.ts";
import { idea } from "../../src/testing/fixtures.ts";
import { studioStoreContract } from "../../src/testing/studio-store.contract.ts";
import { pool, recreate, urlAs } from "./setup.ts";

const studio = pool(urlAs("studio"));
const runner = pool(urlAs("components"));

studioStoreContract("PostgreSQL", async () => {
  await recreate();
  const content = createPostgresContentStore(runner);
  return {
    store: createPostgresStudioStore(studio),
    events: createPostgresArtifactEvents(studio),
    hasContent: async (hash) => (await content.missing([hash])).length === 0,
    seedPending: async (artifact, type, reader) => {
      const work = crypto.randomUUID();
      await studio`insert into quatilo.work_items
        (id, type, version, time, producer, actor_kind, actor_id, artifact, payload, state)
        values (${work}, 'session.run', 1, now(), 'studio', 'component', 'studio',
          ${artifact}, '{}'::jsonb, 'completed')`;
      const facts = postgresFactStore(runner);
      const order = await facts.transaction(async (tx) => {
        const runnerFact = type.startsWith("run.");
        const payload =
          type === "run.attempt-ended"
            ? {
                runId: work,
                attempt: 1,
                ending: "result",
                result: null,
                item: "given-up",
                attempts: null,
              }
            : type === "run.pull-request-ready"
              ? {
                  runId: work,
                  attempt: 1,
                  service: "api",
                  number: 12,
                  url: "https://example.com",
                  opened: true,
                }
              : type === "flow-run.finished"
                ? { flow: "review" }
                : {
                    executionRun: crypto.randomUUID(),
                    execution: "implement",
                    mode: "from-scratch",
                    note: null,
                    roles: ["product"],
                  };
        const result = await writeFacts(facts, tx, [
          {
            id: crypto.randomUUID(),
            type,
            version: 1,
            time: new Date().toISOString(),
            producer: runnerFact ? "runner" : "studio",
            actor: runnerFact
              ? { kind: "component", id: "runner/test" }
              : { kind: "person", id: "ana" },
            artifact,
            flowRun: crypto.randomUUID(),
            causedBy: work,
            payload,
          },
        ]);
        if (isFactWriteRefused(result)) throw new Error(JSON.stringify(result));
        return { commit: true, result: result[0]?.order ?? 0 };
      });
      return async () => {
        await facts.transaction(async (tx) => {
          await facts.lockPosition(tx, reader);
          await facts.movePosition(tx, reader, order);
          return { commit: true, result: null };
        });
      };
    },
    seedWork: async (artifact) => {
      await studio`insert into quatilo.work_items
        (id, type, version, time, producer, actor_kind, actor_id, artifact, payload)
        values (${crypto.randomUUID()}, 'session.run', 1, now(), 'studio',
          'component', 'studio', ${artifact}, '{}'::jsonb)`;
    },
    hashOf: async (text) => {
      const written = await content.write(new TextEncoder().encode(text));
      if (written.kind !== "written") throw new Error(written.reason);
      return written.hash;
    },
  };
});

test("a flow copy stored before flows had requirements reads with none", async () => {
  await recreate();
  const store = createPostgresStudioStore(studio);
  const { requires: _, ...old } = idea;
  const artifact = "00000000-0000-4000-8000-00000000a001";
  await store.transaction(async (tx) => {
    await store.apply(tx, artifact, [
      {
        kind: "insert-artifact",
        id: artifact,
        createdBy: "ana",
        createdAt: "2026-12-08T00:00:00.000Z",
      },
      {
        kind: "insert-flow-run",
        id: "00000000-0000-4000-8000-00000000f001",
        artifact,
        ordinal: 1,
        flow: old as unknown as Flow,
        startedBy: "ana",
        startedAt: "2026-12-08T00:00:00.000Z",
      },
    ]);
    return { commit: true, result: null };
  });
  const read = await store.transaction(async (tx) => ({
    commit: false,
    result: await store.loadArtifact(tx, artifact, false),
  }));
  expect(read?.runs[0]?.flow.requires).toEqual([]);
  expect(read?.runs[0]?.flow.id).toBe("idea");
});
