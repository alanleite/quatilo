import { expect, test } from "bun:test";
import {
  allArtifacts,
  artifactMatches,
  flowRunsView,
  libraryView,
  mockupsOf,
  previewDocument,
} from "../../src/domain/artifacts.ts";
import { createFakeDevDatabase } from "../../src/testing/dev-database.fake.ts";
import { libraryIds, librarySeed } from "../../src/testing/seed.ts";

const checkout = async () => {
  const db = createFakeDevDatabase(librarySeed);
  const read = await db.artifact(libraryIds.checkout);
  if (!read.ok || !read.data) throw new Error("missing test artifact");
  return read.data;
};

test("shows considered files first, size including disregarded files and latest history first", async () => {
  const detail = await checkout();
  const library = libraryView(detail.library, detail.actions);
  expect(library).toMatchObject({
    considered: 2,
    disregarded: 1,
    bytes: 21,
    consideredLimit: 20,
    bytesLimit: 100_000_000,
    fileBytesLimit: 10_000_000,
  });
  expect(
    library.files.map(({ name, origin, last }) => [
      name,
      origin?.action,
      last?.action,
    ]),
  ).toEqual([
    ["notes.md", "attached", "attached"],
    ["research.md", "added", "added"],
    ["sketch.png", "attached", "disregarded"],
  ]);
  expect(library.history.map(({ seq }) => seq)).toEqual(["4", "3", "2", "1"]);
});

test("reads a recorded version, reviews and its mockup's pinned and unpinned comments", async () => {
  const detail = await checkout();
  expect(flowRunsView(detail)).toMatchObject([
    {
      flowName: "Change",
      steps: [
        {
          name: "Spec",
          state: "finished",
          versions: [
            {
              number: 1,
              approvals: [{ person: "ana" }],
              revisions: [{ person: "bruno" }],
            },
          ],
        },
        { name: "Plan", state: "writing", versions: [] },
      ],
    },
  ]);
  const [mockup] = mockupsOf(detail);
  expect(mockup?.file?.path).toBe("mockup.html");
  expect(
    mockup?.pins.map(({ comment, x, y }) => [comment.person, x, y]),
  ).toEqual([
    ["ana", 0.25, 0.5],
    ["bruno", 1, null],
  ]);
  expect(mockup?.loose.map(({ person }) => person)).toEqual(["alan"]);
});

test("filters by archive status and matches a title, author, flow or id", async () => {
  const detail = await checkout();
  const row = { ...detail.artifact, title: "Révision" };
  for (const query of ["revision", "ana", "Change", libraryIds.checkout])
    expect(artifactMatches(row, { ...allArtifacts, query })).toBe(true);
  expect(artifactMatches(row, { show: "archived", query: "" })).toBe(false);
  expect(artifactMatches(row, { show: "all", query: "missing" })).toBe(false);
});

test("a preview document allows no script or network and drops a refresh", () => {
  const html = previewDocument(
    '<META HTTP-EQUIV="refresh" content="0;url=https://example.com"><meta http-equiv=refresh content=1><h1>Pay</h1>',
  );
  expect(html).toStartWith(
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\';',
  );
  expect(html.toLowerCase()).not.toContain("refresh");
  expect(html).toEndWith("<h1>Pay</h1>");
});

test("mockups of the newest flow run come first", async () => {
  const detail = await checkout();
  const [run] = detail.flowRuns;
  if (!run) throw new Error("missing run");
  const older = {
    ...run,
    id: "f0000000-0000-4000-8000-0000000000ff",
    ordinal: 0,
  };
  const field = detail.fields.find((f) => f.component === "mockup");
  if (!field) throw new Error("missing mockup");
  const views = mockupsOf({
    ...detail,
    flowRuns: [older, ...detail.flowRuns],
    fields: [{ ...field, flowRun: older.id }, ...detail.fields],
  });
  expect(views.map((view) => view.flowRun)).toEqual([run.id, older.id]);
});
