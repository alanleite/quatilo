// The contract every Workspace passes: what the folder holds, read each time.
import { describe, expect, test } from "bun:test";
import type { Workspace } from "../ports.ts";
import {
  catalogYaml,
  ideaYaml,
  modelsYaml,
  opencodeJson,
  optionsYaml,
  teamYaml,
} from "./fixtures.ts";

export type WorkspaceHarness = Readonly<{
  workspace: Workspace;
  /** Writes a file of the workspace, at a path such as `flows/idea.yaml`: JSON when the path ends in `.json`, YAML otherwise. */
  write: (path: string, content: unknown) => Promise<void>;
  /** Writes text that is neither YAML nor JSON. */
  writeText: (path: string, text: string) => Promise<void>;
}>;

export function workspaceContract(
  name: string,
  setup: () => Promise<WorkspaceHarness>,
) {
  describe(`Workspace contract: ${name}`, () => {
    test("each file reads back parsed, flows and teams sorted by file", async () => {
      const h = await setup();
      await h.write("catalog.yaml", catalogYaml);
      await h.write("studio.yaml", optionsYaml);
      await h.write("models.yaml", modelsYaml);
      await h.write("opencode.json", opencodeJson);
      await h.write("flows/b.yaml", ideaYaml);
      await h.write("flows/a.yaml", { ...ideaYaml, id: "other" });
      await h.write("teams/team.yaml", teamYaml);
      expect(await h.workspace.catalog()).toEqual({ parsed: catalogYaml });
      expect(await h.workspace.options()).toEqual({ parsed: optionsYaml });
      expect(await h.workspace.models()).toEqual({ parsed: modelsYaml });
      expect(await h.workspace.opencode()).toEqual({ parsed: opencodeJson });
      expect((await h.workspace.flows()).map((f) => f.file)).toEqual([
        "a.yaml",
        "b.yaml",
      ]);
      expect(await h.workspace.teams()).toEqual([
        { file: "team.yaml", content: { parsed: teamYaml } },
      ]);
    });

    test("a text file reads back as it is, a missing one is unreadable, and a change is read the next time", async () => {
      const h = await setup();
      expect("unreadable" in (await h.workspace.text("round.md"))).toBe(true);
      await h.writeText("round.md", "# Rounds\n\nWrite fields.json.\n");
      expect(await h.workspace.text("round.md")).toEqual({
        text: "# Rounds\n\nWrite fields.json.\n",
      });
      await h.writeText("texts/round.md", "Another text.");
      expect(await h.workspace.text("texts/round.md")).toEqual({
        text: "Another text.",
      });
      await h.writeText("round.md", "Changed.");
      expect(await h.workspace.text("round.md")).toEqual({ text: "Changed." });
    });

    test("a missing or broken file is unreadable, and a change is read the next time", async () => {
      const h = await setup();
      expect("unreadable" in (await h.workspace.catalog())).toBe(true);
      expect(await h.workspace.flows()).toEqual([]);
      await h.writeText("flows/broken.yaml", "steps: [unclosed");
      const [broken] = await h.workspace.flows();
      expect(broken?.file).toBe("broken.yaml");
      expect(broken !== undefined && "unreadable" in broken.content).toBe(true);
      await h.write("catalog.yaml", { components: {} });
      expect(await h.workspace.catalog()).toEqual({
        parsed: { components: {} },
      });
    });

    test("executions read back parsed and sorted by file, with or without restart roles; a missing folder is empty", async () => {
      const h = await setup();
      expect(await h.workspace.executions()).toEqual([]);
      const withRoles = {
        version: 1,
        id: "implement",
        restart: { roles: ["engineering"] },
        steps: [],
      };
      const withoutRoles = { version: 1, id: "other", steps: [] };
      await h.write("executions/b.yaml", withRoles);
      await h.write("executions/a.yaml", withoutRoles);
      expect(await h.workspace.executions()).toEqual([
        { file: "a.yaml", content: { parsed: withoutRoles } },
        { file: "b.yaml", content: { parsed: withRoles } },
      ]);
      await h.write("executions/b.yaml", {
        ...withRoles,
        restart: { roles: ["product"] },
      });
      expect((await h.workspace.executions())[1]?.content).toEqual({
        parsed: { ...withRoles, restart: { roles: ["product"] } },
      });
    });

    test("a missing or broken models.yaml or opencode.json is unreadable, and a change is read the next time", async () => {
      const h = await setup();
      expect("unreadable" in (await h.workspace.models())).toBe(true);
      expect("unreadable" in (await h.workspace.opencode())).toBe(true);
      await h.writeText("models.yaml", "default: [unclosed");
      await h.writeText("opencode.json", "{ not json");
      expect("unreadable" in (await h.workspace.models())).toBe(true);
      expect("unreadable" in (await h.workspace.opencode())).toBe(true);
      await h.write("models.yaml", modelsYaml);
      await h.write("opencode.json", { provider: {} });
      expect(await h.workspace.models()).toEqual({ parsed: modelsYaml });
      expect(await h.workspace.opencode()).toEqual({
        parsed: { provider: {} },
      });
    });
  });
}
