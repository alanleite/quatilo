import { expect, test } from "bun:test";
import { validateEventForWrite } from "@quatilo/contracts";
import {
  admitGeneratedLibraryFiles,
  attachLibraryFile,
  changeLibraryFile,
  generatedLibraryFact,
  type Library,
} from "../../src/domain/library.ts";

const empty: Library = { files: [], revision: 0 };
const file = {
  id: "one",
  artifact: "artifact",
  hash: "sha256:one",
  name: "first.txt",
  mediaType: "text/plain",
  size: 5,
  considered: true,
};

test("generated library fact matches the component contract and names the round", () => {
  const action = {
    artifact: "artifact",
    file: "589d7b1a-8f06-4a77-89d5-680319a094c8",
    person: null,
    action: "added" as const,
    round: "a1d93f0c-7454-4c65-858a-cb7b32955d84",
    flowRun: "flow-run",
    stepIndex: 0,
    version: 2,
    at: "2026-12-14T12:00:00Z",
  };
  const fact = generatedLibraryFact(
    "c8f09fc5-2dc4-4ba3-9850-dded419da518",
    action,
    "report.pdf",
    "plan",
  );
  expect(fact).toMatchObject({
    type: "artifact-file.added",
    actor: { kind: "component", id: "studio" },
    artifactVersion: "flow-run/plan/2",
    payload: {
      file: action.file,
      name: "report.pdf",
      step: "plan",
      round: action.round,
    },
  });
  expect(validateEventForWrite(fact).ok).toBe(true);
});

test("reattachment preserves the first name and only changes selection when needed", () => {
  const first = attachLibraryFile(empty, file);
  expect(first.kind).toBe("changed");
  if (first.kind !== "changed") return;
  const discarded = changeLibraryFile(first.library, file.id, false);
  expect(discarded.kind).toBe("changed");
  if (discarded.kind !== "changed") return;
  const repeated = attachLibraryFile(discarded.library, {
    ...file,
    id: "two",
    name: "different.txt",
  });
  expect(repeated).toEqual({
    kind: "changed",
    library: {
      files: [file],
      revision: 3,
    },
    file,
  });
  if (repeated.kind !== "changed") return;
  const noChange = changeLibraryFile(repeated.library, file.id, true);
  expect(noChange.kind).toBe("unchanged");
});

test("generated batch retains existing state and admits each new hash once", () => {
  const existing = { ...file, considered: false };
  const library = { files: [existing], revision: 4 };
  const next = { ...file, id: "two", hash: "two", name: "new.txt" };
  const result = admitGeneratedLibraryFiles(library, [
    { ...file, id: "duplicate", name: "renamed.txt" },
    next,
    { ...next, id: "three", name: "other.txt" },
  ]);
  expect(result).toEqual({
    kind: "changed",
    library: { files: [existing, next], revision: 5 },
    admitted: [next],
  });
  expect(admitGeneratedLibraryFiles(library, [file])).toEqual({
    kind: "unchanged",
    library,
    admitted: [],
  });
});

test("generated batch refuses the entire batch on limits", () => {
  const files = Array.from({ length: 19 }, (_, i) => ({
    ...file,
    id: String(i),
    hash: String(i),
  }));
  const library = { files, revision: 7 };
  const first = { ...file, id: "a", hash: "a" };
  const second = { ...file, id: "b", hash: "b" };
  expect(admitGeneratedLibraryFiles(library, [first, second])).toEqual({
    kind: "refused",
    reason: "too many considered files",
  });
  expect(library.files).toEqual(files);
  expect(
    admitGeneratedLibraryFiles(
      {
        files: [{ ...file, considered: false, size: 99_999_995 }],
        revision: 1,
      },
      [first, second],
    ),
  ).toEqual({ kind: "refused", reason: "library too large" });
  expect(
    admitGeneratedLibraryFiles(empty, [{ ...first, size: 10_000_001 }]),
  ).toEqual({
    kind: "refused",
    reason: "file too large",
  });
});

test("selection and retained-content limits refuse without changing the library", () => {
  const files = Array.from({ length: 20 }, (_, i) => ({
    ...file,
    id: String(i),
    hash: String(i),
  }));
  const full: Library = { files, revision: 1 };
  expect(
    attachLibraryFile(full, { ...file, id: "extra", hash: "extra" }),
  ).toEqual({
    kind: "refused",
    reason: "too many considered files",
  });
  expect(
    attachLibraryFile(
      {
        files: [{ ...file, size: 100_000_000, considered: false }],
        revision: 0,
      },
      { ...file, id: "extra", hash: "extra" },
    ),
  ).toEqual({ kind: "refused", reason: "library too large" });
});
