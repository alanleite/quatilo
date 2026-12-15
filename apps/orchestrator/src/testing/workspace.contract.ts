// The contract every Workspace passes: the fake and the folder. Each folder
// gives its YAML files by name, parsed or unreadable; the skills by name;
// `orchestrator.yaml` and `.env` or null.
import { describe, expect, test } from "bun:test";
import type { Workspace } from "../ports.ts";
import {
  apiYaml,
  implementYaml,
  listenerYaml,
  modelsYaml,
  opencodeJson,
  webYaml,
} from "./fixtures.ts";

export type WorkspaceSeed = Readonly<{
  listeners: Record<string, unknown>;
  executions: Record<string, unknown>;
  services: Record<string, unknown>;
  skills: readonly string[];
  options: unknown | null;
  env: string | null | Readonly<{ unreadable: string }>;
  models: unknown | null;
  opencode: unknown | null;
}>;

export function workspaceContract(
  name: string,
  setup: (seed: WorkspaceSeed) => Promise<Workspace>,
) {
  describe(`Workspace contract: ${name}`, () => {
    test("each folder gives its files by name, parsed", async () => {
      const ws = await setup({
        listeners: { "implement.yaml": listenerYaml },
        executions: { "implement.yaml": implementYaml },
        services: { "web.yaml": webYaml, "api.yaml": apiYaml },
        skills: ["validate-change", "implement-plan"],
        options: { mergePollSeconds: 5 },
        env: "QUATILO_GITHUB_TOKEN=abc\n",
        models: modelsYaml,
        opencode: opencodeJson,
      });
      expect(await ws.listeners()).toEqual([
        { file: "implement.yaml", content: { parsed: listenerYaml } },
      ]);
      expect(await ws.executions()).toEqual([
        { file: "implement.yaml", content: { parsed: implementYaml } },
      ]);
      expect((await ws.services()).map((f) => f.file)).toEqual([
        "api.yaml",
        "web.yaml",
      ]);
      expect(await ws.skills()).toEqual(["implement-plan", "validate-change"]);
      expect(await ws.options()).toEqual({
        file: "orchestrator.yaml",
        content: { parsed: { mergePollSeconds: 5 } },
      });
      expect(await ws.env()).toBe("QUATILO_GITHUB_TOKEN=abc\n");
      expect(await ws.models()).toEqual({
        file: "models.yaml",
        content: { parsed: modelsYaml },
      });
      expect(await ws.opencode()).toEqual({
        file: "opencode.json",
        content: { parsed: opencodeJson },
      });
    });

    test("an empty workspace gives empty folders and nulls", async () => {
      const ws = await setup({
        listeners: {},
        executions: {},
        services: {},
        skills: [],
        options: null,
        env: null,
        models: null,
        opencode: null,
      });
      expect(await ws.listeners()).toEqual([]);
      expect(await ws.executions()).toEqual([]);
      expect(await ws.services()).toEqual([]);
      expect(await ws.skills()).toEqual([]);
      expect(await ws.options()).toBeNull();
      expect(await ws.env()).toBeNull();
      expect(await ws.models()).toMatchObject({
        file: "models.yaml",
        content: { unreadable: expect.any(String) },
      });
      expect(await ws.opencode()).toMatchObject({
        file: "opencode.json",
        content: { unreadable: expect.any(String) },
      });
    });

    test("an unreadable environment file is not mistaken for an absent file", async () => {
      const ws = await setup({
        listeners: {},
        executions: {},
        services: {},
        skills: [],
        options: null,
        env: { unreadable: "unreadable" },
        models: null,
        opencode: null,
      });
      expect(await ws.env()).toMatchObject({ unreadable: expect.any(String) });
    });
  });
}
