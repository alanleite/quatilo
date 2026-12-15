import { z } from "zod";
import { launchGuardrail } from "../managed-launch";
import { branchName, safeName } from "../runner/step-request";

/**
 * The workspace's `services/` folder, version 1: one file per repository the
 * company runs, read the same way by every component that reads it, the
 * Runner and the Orchestrator (specs/015-runner-repositories,
 * contracts/workspace-services.md). Reading the files and parsing YAML stay
 * in each component's adapters; this validates what they parsed.
 */

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
const whitespaceOrControl = /[\s\u0000-\u001f\u007f]/;

export const mergeMethod = z.enum(["merge", "squash", "rebase"]);
export type MergeMethod = z.infer<typeof mergeMethod>;

export const serviceSchema = z.strictObject({
  version: z.literal(1),
  id: safeName,
  signedCommits: z.boolean().optional(),
  repository: z
    .string()
    .min(1, "must not be empty")
    .max(2048, "must have at most 2048 characters")
    .refine(
      (value) => !whitespaceOrControl.test(value),
      "must not contain whitespace or a control character",
    )
    .refine((value) => !value.startsWith("-"), "must not start with -")
    .refine(
      (value) =>
        !/^[a-z][a-z0-9+.-]*:\/\/[^/]*@/i.test(value) ||
        value.startsWith("ssh://"),
      "must not embed credentials; the Runner sends the token itself",
    ),
  branch: branchName,
  dependsOn: z.array(safeName).default([]),
  merge: z.strictObject({ method: mergeMethod }).optional(),
  launchGuardrail: launchGuardrail.optional(),
});

export type Service = Readonly<z.infer<typeof serviceSchema>>;

/** One file of the folder, as its adapter parsed it. */
export type ServiceFile = Readonly<{ file: string; value: unknown }>;

export type ServicesRead =
  | Readonly<{ kind: "services"; services: readonly Service[] }>
  | Readonly<{ kind: "services-refused"; problems: readonly string[] }>;

/** The ids on a dependency cycle, or null when there is none. */
function cycleOf(services: readonly Service[]): readonly string[] | null {
  // Peel off services whose dependencies are all peeled; what stays holds a cycle.
  const left = (rest: readonly Service[]): readonly Service[] => {
    const ids = new Set(rest.map((s) => s.id));
    const next = rest.filter((s) => s.dependsOn.some((d) => ids.has(d)));
    return next.length === rest.length ? rest : left(next);
  };
  const stuck = left(services);
  const first = stuck[0];
  if (first === undefined) return null;
  const byId = new Map(stuck.map((s) => [s.id, s] as const));
  // Every stuck service depends on another stuck one, so this walk repeats.
  const walk = (path: readonly string[]): readonly string[] => {
    const last = path[path.length - 1] ?? first.id;
    const next = byId.get(last)?.dependsOn.find((d) => byId.has(d)) ?? first.id;
    return path.includes(next)
      ? [...path.slice(path.indexOf(next)), next]
      : walk([...path, next]);
  };
  return walk([first.id]);
}

/**
 * The services of the folder, sorted by id, or every problem at once: a file
 * that breaks the schema, two files with one id or one repository, a
 * dependency on an id no service has, or a cycle.
 */
export function validateServices(files: readonly ServiceFile[]): ServicesRead {
  const parsed = files.map((f) => ({
    file: f.file,
    result: serviceSchema.safeParse(f.value),
  }));
  const fileProblems = parsed.flatMap((p) =>
    p.result.success
      ? []
      : p.result.error.issues.map(
          (issue) =>
            `${p.file}: ${issue.path.join(".") || "(root)"}: ${issue.message}`,
        ),
  );
  const valid = parsed.flatMap((p) =>
    p.result.success ? [{ file: p.file, service: p.result.data }] : [],
  );
  const repeated = (key: "id" | "repository"): readonly string[] =>
    valid.flatMap((v, i) => {
      const first = valid.findIndex((w) => w.service[key] === v.service[key]);
      return first < i
        ? [
            `${v.file}: ${key} ${v.service[key]} is also declared by ${valid[first]?.file}`,
          ]
        : [];
    });
  const ids = new Set(valid.map((v) => v.service.id));
  const unknown = valid.flatMap((v) => [
    ...v.service.dependsOn
      .filter((d) => !ids.has(d))
      .map((d) => `${v.file}: dependsOn names ${d}, which no service declares`),
    ...v.service.dependsOn
      .filter((d, i) => v.service.dependsOn.indexOf(d) < i)
      .map((d) => `${v.file}: dependsOn repeats ${d}`),
  ]);
  const services = valid.map((v) => v.service);
  const cycle = unknown.length === 0 ? cycleOf(services) : null;
  const problems = [
    ...fileProblems,
    ...repeated("id"),
    ...repeated("repository"),
    ...unknown,
    ...(cycle === null
      ? []
      : [`the dependencies form a cycle: ${cycle.join(" -> ")}`]),
  ];
  if (problems.length > 0) return { kind: "services-refused", problems };
  return {
    kind: "services",
    services: services.toSorted((a, b) => (a.id < b.id ? -1 : 1)),
  };
}
