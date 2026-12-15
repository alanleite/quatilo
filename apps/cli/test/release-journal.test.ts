import { expect, test } from "bun:test";
import {
  advanceJournal,
  parseJournal,
  recoveryAction,
} from "../src/domain/release";

const journal = {
  version: 1,
  previous: {
    path: "/versions/old",
    schema: `sha256:${"a".repeat(64)}`,
    commit: null,
  },
  candidate: {
    path: "/versions/new",
    schema: `sha256:${"a".repeat(64)}`,
    commit: "b".repeat(40),
  },
  forceUpgrade: false,
  forceRollback: false,
  fenceToken: "c".repeat(64),
  phase: "prepared",
} as const;

test("accepts complete journal identities even when the schema changes", () => {
  expect(parseJournal(journal)).toEqual(journal);
  expect(
    parseJournal({
      ...journal,
      candidate: { ...journal.candidate, schema: `sha256:${"c".repeat(64)}` },
    }),
  ).not.toBeNull();
  expect(
    parseJournal({
      ...journal,
      previous: { ...journal.previous, path: "relative" },
    }),
  ).toBeNull();
  for (const path of [
    "/",
    "/versions/../new",
    "/versions//new",
    "/versions/new/",
  ])
    expect(
      parseJournal({ ...journal, previous: { ...journal.previous, path } }),
    ).toBeNull();
  expect(parseJournal({ ...journal, previous: journal.candidate })).toBeNull();
  expect(parseJournal({ ...journal, phase: "unknown" })).toBeNull();
  expect(parseJournal({ ...journal, fenceToken: "bad" })).toBeNull();
  expect(parseJournal({ ...journal, extra: true })).toBeNull();
});

test("advances only valid upgrade and recovery transitions", () => {
  const drained = advanceJournal(journal, "drained");
  expect(drained?.phase).toBe("drained");
  expect(advanceJournal(journal, "healthy")).toBeNull();
  if (!drained) return;
  expect(advanceJournal(drained, "switched")).toBeNull();
  const migrating = advanceJournal(drained, "migrating");
  const switched = migrating && advanceJournal(migrating, "switched");
  expect(switched && advanceJournal(switched, "healthy")?.phase).toBe(
    "healthy",
  );
  const restoring = switched && advanceJournal(switched, "restoring");
  expect(restoring && advanceJournal(restoring, "restored")?.phase).toBe(
    "restored",
  );
  expect(restoring && advanceJournal(restoring, "recovery-failed")?.phase).toBe(
    "recovery-failed",
  );
  expect(advanceJournal(journal, "restoring")?.phase).toBe("restoring");
  expect(
    advanceJournal({ ...journal, phase: "recovery-failed" }, "restoring")
      ?.phase,
  ).toBe("restoring");
  expect(restoring && advanceJournal(restoring, "healthy")).toBeNull();
});

test("an interrupted upgrade is never mistaken for success", () => {
  for (const phase of ["prepared", "drained", "switched", "restoring"] as const)
    expect(recoveryAction({ ...journal, phase })).toBe("restore");
  expect(recoveryAction({ ...journal, phase: "recovery-failed" })).toBe(
    "restore",
  );
  expect(recoveryAction({ ...journal, phase: "migrating" })).toBe(
    "operator-recovery",
  );
  expect(recoveryAction({ ...journal, phase: "healthy" })).toBe(
    "verify-candidate",
  );
  expect(recoveryAction({ ...journal, phase: "restored" })).toBe(
    "verify-previous",
  );
});
