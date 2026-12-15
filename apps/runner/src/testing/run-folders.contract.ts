// The contract every RunFolders passes: the local disk and the fake (FR-035,
// CI-005).
import { describe, expect, test } from "bun:test";
import { cancellationFrom } from "../domain/cancellation.ts";
import type { RunnerOwner } from "../domain/identity.ts";
import type { RunLayout } from "../domain/layout.ts";
import type { ContentRead } from "../domain/observed.ts";
import type { RunFolders } from "../ports.ts";

export type PlantedEntry =
  | Readonly<{ kind: "file"; text: string }>
  | Readonly<{ kind: "folder" }>
  /** A link to a file, or for `output/files` a folder, outside the run folder. */
  | Readonly<{ kind: "link" }>;

export type RunFoldersHarness = Readonly<{
  /** A command on the runs folder, owned by `owner`. */
  folders: RunFolders;
  owner: RunnerOwner;
  /** Another command on the same runs folder, with this owner or the first one's. */
  another: (owner?: RunnerOwner) => RunFolders;
  /** A run folder with no marker, as one whose process died right after creating it. */
  bare: (name: string) => Promise<void>;
  /** Takes a place in another process; `kill` ends that process without releasing it. */
  holdInAnotherProcess: () => Promise<Readonly<{ kill: () => Promise<void> }>>;
  /** A command on a runs folder whose places cannot be written. */
  unwritablePlaces: () => Promise<RunFolders>;
  /** Puts an entry in a run folder, as the session would. */
  plant: (name: string, path: string, entry: PlantedEntry) => Promise<void>;
  /** A file's text in a run folder, or null. */
  fileText: (name: string, path: string) => Promise<string | null>;
}>;

const hashA = `sha256:${"a".repeat(64)}`;
const hashB = `sha256:${"b".repeat(64)}`;

const layout: RunLayout = {
  folders: ["versions", "versions/brief", "input", "output", "output/files"],
  files: [
    {
      path: "versions/brief/brief.md",
      source: { kind: "content", hash: hashA },
    },
    {
      path: "versions/brief/images/flow.png",
      source: { kind: "content", hash: hashB },
    },
    { path: "input/input.json", source: { kind: "text", text: "null" } },
  ],
};

const contents: Readonly<Record<string, string>> = {
  [hashA]: "# Brief\n",
  [hashB]: "PNG",
};

const store = async (hash: string): Promise<ContentRead> => {
  const text = contents[hash];
  return text === undefined
    ? { kind: "missing" }
    : { kind: "found", bytes: new TextEncoder().encode(text) };
};

let counter = 0;
const newName = () => {
  counter += 1;
  return `run-${counter}-1`;
};

const later = (ms: number) =>
  new Promise<"pending">((resolve) => setTimeout(() => resolve("pending"), ms));

const cancelAfter = (ms: number) => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return cancellationFrom(controller.signal);
};

const never = () => cancellationFrom(new AbortController().signal);

/** `waitMs` covers the implementation's wait between tries for a place. */
export function runFoldersSuite(
  name: string,
  setup: (runsAtOnce: number) => Promise<RunFoldersHarness>,
  waitMs: number,
) {
  describe(`run folders contract: ${name}`, () => {
    test("creates the run folder with the layout", async () => {
      const h = await setup(1);
      const run = newName();
      expect(await h.folders.exists(run)).toBe(false);
      expect(await h.folders.create(run, layout, store)).toEqual({
        kind: "created",
        path: h.folders.path(run),
      });
      expect(await h.folders.exists(run)).toBe(true);
      expect(await h.fileText(run, "versions/brief/brief.md")).toBe(
        "# Brief\n",
      );
      expect(await h.fileText(run, "versions/brief/images/flow.png")).toBe(
        "PNG",
      );
      expect(await h.fileText(run, "input/input.json")).toBe("null");
      expect(await h.folders.listOutput(run)).toEqual([
        { path: "output", kind: "folder", size: 0 },
        { path: "output/files", kind: "folder", size: 0 },
      ]);
      expect(await h.folders.remove(run)).toBe("removed");
    });

    test("content missing from the store stops the creation and names it", async () => {
      const h = await setup(1);
      const run = newName();
      const missing = `sha256:${"c".repeat(64)}`;
      const broken: RunLayout = {
        ...layout,
        files: [
          ...layout.files,
          {
            path: "versions/brief/gone.md",
            source: { kind: "content", hash: missing },
          },
        ],
      };
      expect(await h.folders.create(run, broken, store)).toEqual({
        kind: "content",
        hash: missing,
        problem: "missing",
      });
      expect(await h.folders.remove(run)).toBe("removed");
      expect(await h.folders.exists(run)).toBe(false);
    });

    test("a second create of an existing name fails and leaves the first folder intact", async () => {
      const h = await setup(1);
      const run = newName();
      await h.folders.create(run, layout, store);
      await h.plant(run, "output/files/kept.md", {
        kind: "file",
        text: "kept",
      });
      expect(await h.folders.create(run, layout, store)).toEqual({
        kind: "taken",
      });
      const other = h.another();
      expect(await other.create(run, layout, store)).toEqual({ kind: "taken" });
      expect(await other.remove(run)).toBe("not-created");
      expect(await h.folders.exists(run)).toBe(true);
      expect(await h.fileText(run, "output/files/kept.md")).toBe("kept");
      expect(await h.folders.remove(run)).toBe("removed");
    });

    test("every folder created names its owner in runner.json (spec 006)", async () => {
      const h = await setup(1);
      const run = newName();
      await h.folders.create(run, layout, store);
      expect(JSON.parse((await h.fileText(run, "runner.json")) ?? "")).toEqual({
        name: h.owner.name,
        instance: h.owner.instance,
        command: h.owner.command,
      });
      await h.folders.remove(run);
    });

    test("leftovers are the folders an earlier process of the same name and command created, and only those can be removed as leftovers (spec 006, CI-001)", async () => {
      const h = await setup(1);
      const [earlier, otherName, runStep, bare, own] = [
        newName(),
        newName(),
        newName(),
        newName(),
        newName(),
      ];
      await h
        .another({ ...h.owner, instance: "earlier" })
        .create(earlier, layout, store);
      await h
        .another({ ...h.owner, name: "someone-else" })
        .create(otherName, layout, store);
      await h
        .another({ ...h.owner, command: "run-step", instance: "earlier" })
        .create(runStep, layout, store);
      await h.bare(bare);
      await h.folders.create(own, layout, store);
      expect(await h.folders.leftovers()).toEqual([earlier]);
      for (const name of [otherName, runStep, bare, own, "places"])
        expect(await h.folders.removeLeftover(name)).toBe("refused");
      expect(await h.folders.removeLeftover(earlier)).toBe("removed");
      expect(await h.folders.exists(earlier)).toBe(false);
      for (const name of [otherName, runStep, bare, own])
        expect(await h.folders.exists(name)).toBe(true);
      expect(await h.folders.leftovers()).toEqual([]);
      await h.folders.remove(own);
    });

    test("writes a text file in a folder it created, never replacing one, never in another's (spec 015)", async () => {
      const h = await setup(1);
      const run = newName();
      expect(await h.folders.writeText(run, "input/x.json", "{}")).toBe(
        "failed",
      );
      await h.folders.create(run, layout, store);
      expect(await h.folders.writeText(run, "input/x.json", "{}\n")).toBe(
        "written",
      );
      expect(await h.fileText(run, "input/x.json")).toBe("{}\n");
      expect(await h.folders.writeText(run, "input/x.json", "again")).toBe(
        "failed",
      );
      expect(await h.fileText(run, "input/x.json")).toBe("{}\n");
      expect(await h.folders.writeText(run, "../escape.json", "x")).toBe(
        "failed",
      );
      expect(await h.folders.writeText(run, "nowhere/x.json", "x")).toBe(
        "failed",
      );
      const other = h.another();
      const theirs = newName();
      await other.create(theirs, layout, store);
      expect(await h.folders.writeText(theirs, "input/x.json", "x")).toBe(
        "failed",
      );
      await h.folders.remove(run);
      await other.remove(theirs);
    });

    test("removes only a folder this process created", async () => {
      const h = await setup(1);
      const run = newName();
      expect(await h.folders.remove(run)).toBe("not-created");
      const other = h.another();
      await other.create(run, layout, store);
      expect(await h.folders.remove(run)).toBe("not-created");
      expect(await h.folders.exists(run)).toBe(true);
      expect(await other.remove(run)).toBe("removed");
      expect(await h.folders.exists(run)).toBe(false);
    });

    test("lists the output without following links", async () => {
      const h = await setup(1);
      const run = newName();
      await h.folders.create(run, layout, store);
      await h.plant(run, "output/files/spec.md", {
        kind: "file",
        text: "12345",
      });
      await h.plant(run, "output/files/empty", { kind: "folder" });
      await h.plant(run, "output/files/docs/a.md", { kind: "file", text: "a" });
      await h.plant(run, "output/files/secret", { kind: "link" });
      await h.plant(run, "output/fields.json", { kind: "file", text: "{}" });
      await h.plant(run, "output/notes.txt", { kind: "file", text: "ignored" });
      expect(await h.folders.listOutput(run)).toEqual([
        { path: "output", kind: "folder", size: 0 },
        { path: "output/files", kind: "folder", size: 0 },
        { path: "output/files/docs", kind: "folder", size: 0 },
        { path: "output/files/docs/a.md", kind: "file", size: 1 },
        { path: "output/files/empty", kind: "folder", size: 0 },
        { path: "output/files/secret", kind: "other", size: 0 },
        { path: "output/files/spec.md", kind: "file", size: 5 },
      ]);
      await h.folders.remove(run);
    });

    test("output/fields.json is neither listed nor readable", async () => {
      const h = await setup(1);
      const run = newName();
      await h.folders.create(run, layout, store);
      await h.plant(run, "output/fields.json", { kind: "file", text: "{}" });
      expect(await h.folders.listOutput(run)).toEqual([
        { path: "output", kind: "folder", size: 0 },
        { path: "output/files", kind: "folder", size: 0 },
      ]);
      expect(await h.folders.readOutput(run, "output/fields.json")).toBe(
        "failed",
      );
      await h.folders.remove(run);
    });

    test("output/files as a link is listed as other, and nothing behind it", async () => {
      const h = await setup(1);
      const run = newName();
      await h.folders.create(run, layout, store);
      await h.plant(run, "output/files", { kind: "link" });
      expect(await h.folders.listOutput(run)).toEqual([
        { path: "output", kind: "folder", size: 0 },
        { path: "output/files", kind: "other", size: 0 },
      ]);
      await h.folders.remove(run);
    });

    test("reads an output file without following links", async () => {
      const h = await setup(1);
      const run = newName();
      await h.folders.create(run, layout, store);
      await h.plant(run, "output/files/spec.md", {
        kind: "file",
        text: "spec",
      });
      await h.plant(run, "output/files/secret", { kind: "link" });
      const read = await h.folders.readOutput(run, "output/files/spec.md");
      expect(read).not.toBe("failed");
      if (read !== "failed")
        expect(new TextDecoder().decode(read)).toBe("spec");
      expect(await h.folders.readOutput(run, "output/files/secret")).toBe(
        "failed",
      );
      expect(await h.folders.readOutput(run, "versions/brief/brief.md")).toBe(
        "failed",
      );
      expect(
        await h.folders.readOutput(run, "output/files/../../input/input.json"),
      ).toBe("failed");
      await h.folders.remove(run);
    });

    test("reads nothing through an output/files link", async () => {
      const h = await setup(1);
      const run = newName();
      await h.folders.create(run, layout, store);
      await h.plant(run, "output/files", { kind: "link" });
      expect(await h.folders.readOutput(run, "output/files/secret.txt")).toBe(
        "failed",
      );
      await h.folders.remove(run);
    });

    test("with n places, n holders and one waiting; a released place goes to the waiter", async () => {
      const h = await setup(2);
      const first = h.folders;
      const second = h.another();
      const third = h.another();
      const a = await first.takePlace(never());
      const b = await second.takePlace(never());
      expect(typeof a).toBe("object");
      expect(typeof b).toBe("object");
      if (typeof a !== "object" || typeof b !== "object") return;
      expect(new Set([a.index, b.index])).toEqual(new Set([0, 1]));
      const waiting = third.takePlace(never());
      expect(await Promise.race([waiting, later(waitMs * 3)])).toBe("pending");
      await first.release(a);
      const c = await Promise.race([waiting, later(waitMs * 10)]);
      expect(c).toEqual({ index: a.index });
      if (typeof c === "object") await third.release(c);
      await second.release(b);
    }, 30_000);

    test("a released place can be taken again", async () => {
      const h = await setup(1);
      const place = await h.folders.takePlace(never());
      expect(place).toEqual({ index: 0 });
      if (typeof place !== "object") return;
      await h.folders.release(place);
      const again = await Promise.race([
        h.another().takePlace(never()),
        later(waitMs * 10),
      ]);
      expect(again).toEqual({ index: 0 });
    }, 30_000);

    test("a cancel ends the wait for a place", async () => {
      const h = await setup(1);
      const place = await h.folders.takePlace(never());
      expect(await h.another().takePlace(cancelAfter(waitMs * 2))).toBe(
        "cancelled",
      );
      if (typeof place === "object") await h.folders.release(place);
    }, 30_000);

    test("places that cannot be written fail the take at once, never as occupied", async () => {
      const h = await setup(1);
      const folders = await h.unwritablePlaces();
      expect(
        await Promise.race([
          folders.takePlace(never()).catch(() => "threw"),
          later(waitMs * 10),
        ]),
      ).toBe("failed");
    }, 30_000);

    test("a place held by a process that is killed is free again", async () => {
      const h = await setup(1);
      const holder = await h.holdInAnotherProcess();
      expect(await h.folders.takePlace(cancelAfter(waitMs * 3))).toBe(
        "cancelled",
      );
      await holder.kill();
      const place = await Promise.race([
        h.folders.takePlace(never()),
        later(waitMs * 20),
      ]);
      expect(place).toEqual({ index: 0 });
      if (typeof place === "object") await h.folders.release(place);
    }, 30_000);
  });
}
