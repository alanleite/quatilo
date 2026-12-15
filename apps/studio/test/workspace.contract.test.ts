import { workspaceContract } from "../src/testing/workspace.contract.ts";
import { createFakeWorkspace } from "../src/testing/workspace.fake.ts";

workspaceContract("fake", async () => {
  const fake = createFakeWorkspace();
  const set = (
    path: string,
    content: { parsed: unknown } | { unreadable: string },
  ) => {
    const [folder, file] = path.split("/");
    if (path === "catalog.yaml") fake.files.catalog = content;
    else if (path === "studio.yaml") fake.files.options = content;
    else if (path === "models.yaml") fake.files.models = content;
    else if (path === "opencode.json") fake.files.opencode = content;
    else if (folder === "flows" && file)
      fake.files.flows = [
        ...fake.files.flows.filter((f) => f.file !== file),
        { file, content },
      ];
    else if (folder === "executions" && file)
      fake.files.executions = [
        ...(fake.files.executions ?? []).filter((f) => f.file !== file),
        { file, content },
      ];
    else if (folder === "teams" && file)
      fake.files.teams = [
        ...fake.files.teams.filter((f) => f.file !== file),
        { file, content },
      ];
  };
  return {
    workspace: fake.workspace,
    write: async (path, parsed) =>
      set(path, { parsed: structuredClone(parsed) }),
    writeText: async (path, text) => {
      fake.files.texts = { ...fake.files.texts, [path]: text };
      set(path, {
        unreadable: path.endsWith(".json") ? "not JSON" : "not YAML",
      });
    },
  };
});
