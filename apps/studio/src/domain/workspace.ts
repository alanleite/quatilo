// The workspace's `teams/` and `studio.yaml`, as Studio reads them
// (specs/007-studio/contracts/workspace.md).
import { filePathProblem } from "@quatilo/contracts";
import { z } from "zod";
import { issuesOf, type Problems, safeName } from "./catalog.ts";

export const usernamePattern = /^[a-z0-9][a-z0-9._-]{0,63}$/;

const teamSchema = z.strictObject({
  version: z.literal(1),
  members: z.array(
    z.strictObject({
      email: z.string().min(1),
      name: z.string().min(1),
      username: z.string().regex(usernamePattern, "must be a username"),
      roles: z.array(safeName),
    }),
  ),
});

export type TeamFile = Readonly<{
  file: string;
  content: Readonly<{ parsed: unknown }> | Readonly<{ unreadable: string }>;
}>;

/** Each member's roles by username. */
export type Members = ReadonlyMap<string, readonly string[]>;

/** Every team file, validated; a username appears once across all of them. */
export function parseTeams(files: readonly TeamFile[]): Members | Problems {
  type Checked = Readonly<{
    file: string;
    problems: readonly string[];
    members: z.infer<typeof teamSchema>["members"];
  }>;
  const checked = files.map((file): Checked => {
    if ("unreadable" in file.content)
      return {
        file: file.file,
        problems: [`cannot be read: ${file.content.unreadable}`],
        members: [],
      };
    const parsed = teamSchema.safeParse(file.content.parsed);
    return parsed.success
      ? { file: file.file, problems: [], members: parsed.data.members }
      : { file: file.file, problems: issuesOf(parsed.error), members: [] };
  });
  const problems = checked.flatMap((c) =>
    c.problems.map((p) => `${c.file}: ${p}`),
  );
  const members = checked.flatMap((c) => c.members);
  const usernames = members.map((m) => m.username);
  const repeated = usernames.filter((u, i) => usernames.indexOf(u) !== i);
  const all = [
    ...problems,
    ...[...new Set(repeated)].map(
      (u) => `teams: the username ${u} is repeated`,
    ),
  ];
  if (all.length > 0) return { problems: all };
  return new Map(members.map((m) => [m.username, [...new Set(m.roles)]]));
}

/** A path inside the workspace: relative, with no `.` or `..` segment (spec 012, FR-002). */
const workspacePath = z.string().superRefine((path, ctx) => {
  const problem = filePathProblem(path);
  if (problem !== null)
    ctx.addIssue({ code: "custom", message: `the path ${problem}` });
});

const optionsSchema = z.strictObject({
  version: z.literal(1),
  session: z.strictObject({
    contextLimit: z.number().int().positive(),
    timeoutSeconds: z.number().int().positive(),
  }),
  instructions: workspacePath.optional(),
});

type Session = Readonly<{
  contextLimit: number;
  timeoutSeconds: number;
}>;

/** `studio.yaml` as written: the session defaults and the round text's path, if any. */
export type OptionsFile = Readonly<{
  session: Session;
  instructions: string | null;
}>;

/** Studio's options when a round starts: the session defaults and the round text itself, if any. */
export type StudioOptions = Readonly<{
  session: Session;
  /** The text of the file `studio.yaml` names, sent before every round's request (spec 012, FR-001). */
  instructions: string | null;
}>;

export function parseOptions(raw: unknown): OptionsFile | Problems {
  const parsed = optionsSchema.safeParse(raw);
  return parsed.success
    ? {
        session: parsed.data.session,
        instructions: parsed.data.instructions ?? null,
      }
    : { problems: issuesOf(parsed.error, "studio.yaml") };
}
