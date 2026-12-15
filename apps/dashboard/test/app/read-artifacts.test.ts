import { expect, test } from "bun:test";
import { readArtifact, readArtifacts } from "../../src/app/read-artifacts.ts";
import { mockupsOf } from "../../src/domain/artifacts.ts";
import { createFakeDevDatabase } from "../../src/testing/dev-database.fake.ts";
import { libraryIds, librarySeed } from "../../src/testing/seed.ts";

test("reads the artifact and masks stored text before it leaves the server", async () => {
  const db = createFakeDevDatabase(librarySeed);
  const read = await readArtifact(db)(libraryIds.checkout.toUpperCase());
  expect(read.ok).toBe(true);
  if (!read.ok) throw new Error("expected a stored artifact");
  expect(read.data.artifact.title).toBe("Checkout v2");
  expect(read.data.comments[1]?.text).toBe("token=••• in the hint");
  expect(await readArtifacts(db)()).toMatchObject({
    ok: true,
    data: { total: 2, archived: 1 },
  });
});

test("rejects invalid artifact ids without querying the database", async () => {
  const db = {
    ...createFakeDevDatabase(librarySeed),
    artifact: () => {
      throw new Error("unexpected database read");
    },
  };
  expect(await readArtifact(db)("not-an-id")).toMatchObject({
    ok: false,
    problem: { message: "not an artifact id: a UUID" },
  });
});

test("reports unavailable Studio tables and unknown artifacts", async () => {
  const missing = createFakeDevDatabase(librarySeed, { missing: ["comments"] });
  expect(await readArtifacts(missing)()).toMatchObject({
    ok: false,
    problem: { kind: "missing-table" },
  });
  const db = createFakeDevDatabase(librarySeed);
  expect(
    await readArtifact(db)("a0000000-0000-4000-8000-0000000000ff"),
  ).toMatchObject({
    ok: false,
    problem: { message: "No artifact has that id." },
  });
});

test("masks secret-like summary names and version paths, keeping a mockup tied to its file", async () => {
  const studio = librarySeed.studio;
  if (!studio) throw new Error("seed changed");
  const secret = "token=abcd1234efgh";
  const [run] = studio.flowRuns;
  if (!run) throw new Error("seed changed");
  const seed = {
    ...librarySeed,
    studio: {
      ...studio,
      flowRuns: [
        {
          ...run,
          flow: {
            id: "change",
            name: `Change ${secret}`,
            steps: [
              { id: "spec", name: `Spec ${secret}` },
              { id: "plan", name: `Plan ${secret}` },
            ],
          },
        },
      ],
      files: studio.files.map((f) =>
        f.path === "mockup.html" ? { ...f, path: `${secret}.html` } : f,
      ),
      fields: studio.fields.map((f) =>
        f.component === "mockup" ? { ...f, value: `${secret}.html` } : f,
      ),
    },
  };
  const db = createFakeDevDatabase(seed);
  const list = await readArtifacts(db)();
  const detail = await readArtifact(db)(libraryIds.checkout);
  expect(JSON.stringify(list)).not.toContain("abcd1234efgh");
  expect(JSON.stringify(detail)).not.toContain("abcd1234efgh");
  if (!detail.ok) throw new Error("expected the artifact");
  const [mockup] = mockupsOf(detail.data);
  expect(mockup?.file).not.toBeNull();
});
