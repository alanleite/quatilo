// The contract every Files passes.
import { describe, expect, test } from "bun:test";
import type { UpgradeJournal } from "../domain/release.ts";
import type { State } from "../domain/state.ts";
import type { Files } from "../ports.ts";

export type FilesHarness = Readonly<{ files: Files; root: string }>;

export const sampleState: State = {
  version: 1,
  id: "0123456789ab",
  workspace: "/w",
  credentials: "/c",
  port: 4310,
  databasePort: 55433,
  passwords: {
    superuser: "a".repeat(32),
    studio: "b".repeat(32),
    components: "c".repeat(32),
  },
};

export const sampleJournal: UpgradeJournal = {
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
};

export function filesContract(
  name: string,
  setup: () => Promise<FilesHarness>,
) {
  describe(`Files contract: ${name}`, () => {
    test("folders, a state and JSON written and read back", async () => {
      const h = await setup();
      const data = `${h.root}/data`;
      expect(await h.files.kind(data)).toBeNull();
      await h.files.makeFolder(data);
      expect(await h.files.kind(data)).toBe("folder");
      expect(await h.files.readState(data)).toBeNull();
      await h.files.writeState(data, sampleState);
      expect(await h.files.readState(data)).toEqual(sampleState);
      await h.files.writeJson(`${data}/runner.json`, { a: 1 });
      expect(await h.files.kind(`${data}/runner.json`)).toBe("file");
      expect(await h.files.readYaml(`${data}/runner.json`)).toEqual({ a: 1 });
      expect(await h.files.inside(data, h.root)).toBe(true);
      expect(await h.files.inside(h.root, data)).toBe(false);
      await h.files.writeSecret(`${data}/token`, "test-token");
      expect(await h.files.readText(`${data}/token`)).toBe("test-token");
      expect(await h.files.readText(`${data}/missing`)).toBeNull();
    });

    test("entries lists every file and folder inside a folder, at any depth", async () => {
      const h = await setup();
      const folder = `${h.root}/listed`;
      expect(await h.files.entries(folder)).toBeNull();
      await h.files.makeFolder(folder);
      expect(await h.files.entries(folder)).toEqual([]);
      await h.files.makeFolder(`${folder}/sub`);
      await h.files.writeSecret(`${folder}/key`, "k");
      await h.files.writeSecret(`${folder}/sub/.env`, "e");
      const listed = await h.files.entries(folder);
      expect(listed?.toSorted((a, b) => a.path.localeCompare(b.path))).toEqual([
        { path: "key", kind: "file" },
        { path: "sub", kind: "folder" },
        { path: "sub/.env", kind: "file" },
      ]);
      expect(await h.files.entries(`${folder}/key`)).toBeNull();
    });

    test("a new file is created with its folders and never replaced; a folder can be made private", async () => {
      const h = await setup();
      const folder = `${h.root}/created`;
      expect(await h.files.createFile(`${folder}/a/b.yaml`, "one")).toBe(
        "created",
      );
      expect(await h.files.createFile(`${folder}/a/b.yaml`, "two")).toBe(
        "exists",
      );
      expect(await h.files.readText(`${folder}/a/b.yaml`)).toBe("one");
      expect(await h.files.createFile(`${folder}/c.md`, "")).toBe("created");
      expect(
        (await h.files.entries(folder))?.map((e) => e.path).toSorted(),
      ).toEqual(["a", "a/b.yaml", "c.md"]);
      await h.files.makeFolder(`${folder}/empty`);
      await h.files.makePrivate(`${folder}/empty`);
      expect(await h.files.kind(`${folder}/empty`)).toBe("folder");
    });

    test("the upgrade journal distinguishes missing and invalid state", async () => {
      const h = await setup();
      const data = `${h.root}/journal-data`;
      await h.files.makeFolder(data);
      expect(await h.files.readJournal(data)).toEqual({ kind: "missing" });
      await h.files.writeJournal(data, sampleJournal);
      expect(await h.files.readJournal(data)).toEqual({
        kind: "journal",
        value: sampleJournal,
      });
      await h.files.writeJournal(data, { ...sampleJournal, phase: "drained" });
      expect(await h.files.readJournal(data)).toEqual({
        kind: "journal",
        value: { ...sampleJournal, phase: "drained" },
      });
      expect(await h.files.clearJournal(data, sampleJournal)).toBe(false);
      expect(
        await h.files.clearJournal(data, {
          ...sampleJournal,
          phase: "drained",
        }),
      ).toBe(true);
      expect(await h.files.readJournal(data)).toEqual({ kind: "missing" });
      await h.files.writeJournal(data, sampleJournal);
      await h.files.writeJson(`${data}/upgrade-journal.json`, { version: 999 });
      expect(await h.files.readJournal(data)).toEqual({ kind: "invalid" });
      await expect(h.files.writeJournal(data, sampleJournal)).rejects.toThrow();
      expect(await h.files.readJournal(data)).toEqual({ kind: "invalid" });
    });

    test("only one upgrade holds the installation lock", async () => {
      const h = await setup();
      const data = `${h.root}/locked-data`;
      await h.files.makeFolder(data);
      const first = await h.files.lockUpgrade(data);
      expect(first.kind).toBe("locked");
      if (first.kind !== "locked") return;
      expect(await h.files.lockUpgrade(data)).toEqual({ kind: "busy" });
      await first.release();
      await first.release();
      const next = await h.files.lockUpgrade(data);
      expect(next.kind).toBe("locked");
      if (next.kind === "locked") await next.release();
    });
  });
}
