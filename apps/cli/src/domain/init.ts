// `quatilo init` (specs/094-cli-init): the default workspace, the example
// workspace the CLI carries, with a team of the person running it, and a
// private credentials folder; and the member a first account is for.
import { z } from "zod";
import { type Simulator, simulatorSchema } from "./simulators.ts";

export type TemplateFile = Readonly<{ path: string; content: string }>;

/**
 * The example workspace's files, with the roles its rules name, the providers
 * its default models use and, for `init --demo`, its registry's simulated
 * plugins, built.
 */
export type Template = Readonly<{
  files: readonly TemplateFile[];
  roles: readonly string[];
  providers: readonly string[];
  simulators?: readonly Simulator[];
}>;

const relativePath = z
  .string()
  .min(1)
  .refine(
    (path) =>
      !path.startsWith("/") &&
      path
        .split("/")
        .every((part) => part !== "" && part !== ".." && part !== "."),
    "must be a relative path inside the workspace",
  );

const templateSchema = z.strictObject({
  files: z.array(z.strictObject({ path: relativePath, content: z.string() })),
  roles: z.array(z.string().regex(/^[A-Za-z0-9_-]+$/)).min(1),
  providers: z.array(z.string().regex(/^[A-Za-z0-9_.-]+$/)).min(1),
  simulators: z.array(simulatorSchema).optional(),
});

export const parseTemplate = (raw: unknown): Template | null => {
  const parsed = templateSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
};

/** The username when the operating system user name keeps no valid character. */
export const fallbackUsername = "quatilo";

/** The operating system user name made into a username Studio accepts. */
export function usernameOf(systemUser: string): string {
  const name = systemUser
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 64);
  return name === "" ? fallbackUsername : name;
}

/** The default workspace leaves out the plugin registry, whose plugins `init` does not bring. */
const leftOut = (path: string) =>
  path === "plugins/plugins.yaml" || path.startsWith("teams/");

/** Quoted, so a username such as `true`, `null` or `1000` stays a string in YAML. */
const teamYaml = (username: string, roles: readonly string[]) =>
  [
    "# Each person's username and roles; `quatilo user add` creates an account",
    "# for a username listed here. `quatilo init` listed the person who ran it",
    "# with every role the flows name; change the name and email, and add the",
    "# others.",
    "version: 1",
    "members:",
    `  - email: ${username}@localhost`,
    `    name: ${JSON.stringify(username)}`,
    `    username: ${JSON.stringify(username)}`,
    `    roles: [${roles.join(", ")}]`,
    "",
  ].join("\n");

const credentialsReadme = (providers: readonly string[]) =>
  [
    "# AI provider credentials",
    "",
    "One file per AI provider, named after the provider and holding only its",
    "API key. The Runner mounts this folder read-only into each AI session, and",
    "the workspace's `opencode.json` reads each file.",
    "",
    "The default and fallback models in the workspace's `models.yaml` need:",
    "",
    ...providers.map((provider) => `- \`${provider}\``),
    "",
    "Add a file for any other provider a step or an agent names. Keep this",
    "folder private and out of version control.",
    "",
  ].join("\n");

/** Each file `init` writes, relative to its folder. */
export function initFiles(
  template: Template,
  username: string,
): readonly TemplateFile[] {
  return [
    ...template.files
      .filter((file) => !leftOut(file.path))
      .map((file) => ({
        path: `workspace/${file.path}`,
        content: file.content,
      })),
    {
      path: "workspace/teams/team.yaml",
      content: teamYaml(username, template.roles.toSorted()),
    },
    {
      path: "credentials/README.md",
      content: credentialsReadme(template.providers),
    },
  ];
}

const teamSchema = z.object({
  members: z.array(z.object({ username: z.string() })),
});

/**
 * The member a first account is for: the one the operating system user is,
 * otherwise the first member of the first team file; null when there is none.
 * `teams` are the parsed team files in file order.
 */
export function firstAccountMember(
  teams: readonly unknown[],
  systemUser: string,
): string | null {
  const members = teams.flatMap((team) => {
    const parsed = teamSchema.safeParse(team);
    return parsed.success ? parsed.data.members.map((m) => m.username) : [];
  });
  const self = usernameOf(systemUser);
  return members.includes(self) ? self : (members[0] ?? null);
}
