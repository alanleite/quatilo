// Only Studio's database user inserts approvals, and only from a person
// (User Story 7, SC-005, CI-001); the components' user can do the Runner's
// work (T028).
import { beforeEach, describe, expect, test } from "bun:test";
import { createPostgresContentStore } from "@quatilo/content-store";
import { postgresFactStore, type WrittenFact } from "@quatilo/fact-log";
import {
  claimWork,
  enqueueWork,
  finishWork,
  postgresWorkStore,
} from "@quatilo/work-queue";
import { admin, pool, recreate, urlAs } from "./setup.ts";

const studio = pool(urlAs("studio"));
const components = pool(urlAs("components"));
const inspect = admin();

beforeEach(recreate);

const insertFact = (sql: typeof studio, type: string, actorKind: string) =>
  postgresFactStore(sql).transaction(async (tx) => ({
    commit: true,
    result: await postgresFactStore(sql).append(tx, [
      {
        id: crypto.randomUUID(),
        type,
        version: 1,
        time: new Date().toISOString(),
        producer: "studio",
        actor: { kind: actorKind, id: "ana" },
        artifact: "a",
        artifactVersion: "r/s/1",
        flowRun: "r",
        payload: {},
      } as unknown as WrittenFact,
    ]),
  }));

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return null;
  } catch (error) {
    return (error as { message: string }).message;
  }
};

describe("approvals in the database", () => {
  test("the components' user cannot insert version.approved", async () => {
    expect(
      await failure(() => insertFact(components, "version.approved", "person")),
    ).toContain("row-level security");
  });

  test("Studio's user cannot insert version.approved with an actor that is not a person", async () => {
    expect(
      await failure(() => insertFact(studio, "version.approved", "component")),
    ).toContain("version_approved_by_person");
  });

  test("Studio's user inserts version.approved with a person as actor", async () => {
    expect(
      await failure(() => insertFact(studio, "version.approved", "person")),
    ).toBeNull();
    const store = postgresFactStore(inspect);
    const facts = await store.transaction(async (tx) => ({
      commit: false,
      result: await store.ofArtifact(tx, "a"),
    }));
    expect(facts).toHaveLength(1);
  });

  test("neither user owns the schema or is a superuser", async () => {
    const rows = await inspect<
      { rolname: string; rolsuper: boolean; owns: boolean }[]
    >`
      select rolname, rolsuper,
        exists (select 1 from pg_namespace where nspname = 'quatilo' and nspowner = r.oid) as owns
      from pg_roles r where rolname in ('quatilo_studio', 'quatilo_components') order by rolname`;
    expect([...rows]).toEqual([
      { rolname: "quatilo_components", rolsuper: false, owns: false },
      { rolname: "quatilo_studio", rolsuper: false, owns: false },
    ]);
  });
});

describe("the components' user does the Runner's work", () => {
  test("it claims and finishes a work item, writes a fact, stores content and moves a reader position", async () => {
    const work = postgresWorkStore(components);
    const id = crypto.randomUUID();
    await postgresWorkStore(studio).transaction(async (tx) => ({
      commit: true,
      result: await enqueueWork(
        postgresWorkStore(studio),
        tx,
        [
          {
            id,
            type: "session.run",
            version: 1,
            time: new Date().toISOString(),
            producer: "studio",
            actor: { kind: "component", id: "studio" },
            flowRun: "r",
            payload: {
              session: {
                instructions: "x",
                skill: "s",
                model: "p/m",
                contextLimit: 1,
                timeoutSeconds: 1,
              },
              versions: [],
              input: null,
            },
          },
        ],
        { attemptLimit: 2 },
      ),
    }));
    const claimed = await work.transaction(async (tx) => ({
      commit: true,
      result: await claimWork(work, tx, {
        types: ["session.run"],
        leaseMs: 60_000,
        attemptLimit: 3,
        claimer: "test-runner",
      }),
    }));
    expect(claimed.claimed?.id).toBe(id);
    const finished = await work.transaction(async (tx) => ({
      commit: true,
      result: await finishWork(work, tx, {
        id,
        attempt: 1,
        outcome: "succeeded",
        diagnostic: null,
        retry: true,
        attemptLimit: 3,
      }),
    }));
    expect(finished).toMatchObject({ kind: "finished", item: "completed" });
    expect(
      await failure(() => insertFact(components, "run.validated", "component")),
    ).toBeNull();
    const written = await createPostgresContentStore(components).write(
      new TextEncoder().encode("x"),
    );
    expect(written.kind).toBe("written");
    expect(
      await failure(() =>
        postgresFactStore(components).transaction(async (tx) => {
          const store = postgresFactStore(components);
          await store.lockPosition(tx, "runner");
          await store.movePosition(tx, "runner", 2);
          return { commit: true, result: undefined };
        }),
      ),
    ).toBeNull();
    expect(
      await failure(() => components`select * from quatilo.accounts`),
    ).toContain("permission denied");
  });
});
