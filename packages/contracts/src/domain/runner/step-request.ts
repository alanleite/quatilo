import { z } from "zod";
import { modelChoice, sessionImage, thinking } from "../workspace/models";

/**
 * The Runner's step request, as docs/architecture/runner.md "The step
 * request" defines it, with the structural rules every producer of a request
 * respects (specs/004-runner/data-model.md StepRequest). The timeout's
 * ceiling is the Runner's configuration, so the Runner checks it on top of
 * this schema.
 */

/** Lowercase letters, digits and hyphens, at most 64 characters, starting with a letter or digit. */
export const safeNamePattern = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** `sha256:` followed by 64 lowercase hexadecimal characters. */
export const contentHashPattern = /^sha256:[0-9a-f]{64}$/;

export const safeName = z
  .string()
  .regex(
    safeNamePattern,
    "must be a safe name: lowercase letters, digits and hyphens, at most 64 characters, starting with a letter or digit",
  );

export const contentHash = z
  .string()
  .regex(
    contentHashPattern,
    "must be sha256: followed by 64 lowercase hexadecimal characters",
  );

const positiveInt = z.number().int().positive();

export const sessionControlPort = 4096;

export const previewHostAddress = z
  .ipv4()
  .refine(
    (host) => /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(host),
    "must be a private IPv4 address (RFC 1918)",
  );

export const previewPorts = z
  .array(
    z.union([
      z
        .number()
        .int()
        .min(1)
        .max(sessionControlPort - 1),
      z
        .number()
        .int()
        .min(sessionControlPort + 1)
        .max(65535),
    ]),
  )
  .min(1)
  .max(16)
  .refine((ports) => new Set(ports).size === ports.length, "must be unique")
  .meta({ uniqueItems: true });

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
const controlCharacter = /[\u0000-\u001f\u007f]/;

/** Why a file path is refused, or null when it is a safe relative path. */
export function filePathProblem(path: string): string | null {
  if (path === "") return "must not be empty";
  if (path.startsWith("/")) return "must be relative";
  if (path.includes("\\")) return "must not contain a backslash";
  if (controlCharacter.test(path))
    return "must not contain a control character";
  const segments = path.split("/");
  if (segments.some((s) => s === "")) return "must not have an empty segment";
  if (segments.some((s) => s === "." || s === ".."))
    return "must not have a . or .. segment";
  return null;
}

/** Two paths some disks treat as the same file have the same key. */
const caseKey = (path: string): string => path.normalize("NFC").toLowerCase();

/**
 * Problems among one artifact's paths: two equal when letter case is
 * ignored, or one inside another that is a file, such as `a` and `a/b.txt`.
 */
export function filePathConflicts(paths: readonly string[]): readonly string[] {
  const keys = paths.map(caseKey);
  const keySet = new Set(keys);
  const duplicates = keys.flatMap((key, i) =>
    keys.indexOf(key) < i
      ? [
          `${paths[i]} repeats ${paths[keys.indexOf(key)]} (letter case ignored)`,
        ]
      : [],
  );
  const nested = keys.flatMap((key, i) => {
    const segments = key.split("/");
    const clash = segments
      .slice(1)
      .map((_, n) => segments.slice(0, n + 1).join("/"))
      .find((prefix) => keySet.has(prefix));
    return clash === undefined
      ? []
      : [
          `${paths[i]} is inside ${paths[keys.indexOf(clash)]}, which is a file (letter case ignored)`,
        ];
  });
  return [...duplicates, ...nested];
}

export const filePath = z.string().superRefine((path, ctx) => {
  const problem = filePathProblem(path);
  if (problem !== null) ctx.addIssue({ code: "custom", message: problem });
});

const versionFile = z.strictObject({ path: filePath, hash: contentHash });

const inputVersion = z.strictObject({
  name: safeName,
  version: positiveInt,
  files: z.array(versionFile).superRefine((files, ctx) => {
    for (const message of filePathConflicts(files.map((f) => f.path)))
      ctx.addIssue({ code: "custom", message });
  }),
});

/** `provider/model`: two non-empty parts split at the first `/`. */
export const modelPattern = /^[^/]+\/.+$/;

const model = z.string().regex(modelPattern, "must be provider/model");

/**
 * A branch name the Runner may prepare and push: one or more segments split
 * by `/`, each letters and digits with single `.`, `_` or `-` between them,
 * no segment ending in `.lock`, and not `HEAD` (specs/015-runner-repositories,
 * contracts/step-request.md). Git accepts every name this pattern accepts.
 */
export const branchNamePattern =
  /^(?!HEAD$)(?!.*\.lock(?:\/|$))[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*(?:\/[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*)*$/;

export const branchName = z
  .string()
  .max(200, "must have at most 200 characters")
  .regex(
    branchNamePattern,
    "must be a branch name: segments split by /, each letters and digits with single ., _ or - between them, none ending in .lock, and not HEAD",
  );

/** How the Runner prepares each repository before a code session. */
export const prepareModes = ["continue", "update", "from-scratch"] as const;

export type PrepareMode = (typeof prepareModes)[number];

/** The code part of a request: the artifact's branch, given whole, and how to prepare it. */
export const pullRequestTitleMaxLength = 256;

/**
 * What the requester says of the pull requests a code session ensures
 * (specs/110-reopen-step): the title, the Markdown of the links to the
 * approved work, and the footer that names the execution run and attempt.
 * The Runner puts the session's summary before the links and its checks
 * after them.
 */
export const pullRequestText = z.strictObject({
  title: z
    .string()
    .min(1)
    .max(pullRequestTitleMaxLength)
    .regex(/^[^\r\n]+$/, "must be one line"),
  links: z.string().max(20_000),
  footer: z
    .string()
    .min(1)
    .max(1_000)
    .regex(/^[^\r\n]+$/, "must be one line"),
});

export type PullRequestText = z.infer<typeof pullRequestText>;

export const codeRequest = z.strictObject({
  branch: branchName,
  prepare: z.enum(prepareModes).default("continue"),
  pullRequest: pullRequestText.optional(),
});

export type CodeRequest = z.infer<typeof codeRequest>;

export const readCodeRequest = z.strictObject({
  services: z.array(safeName).min(1).optional(),
});

export const stepRequestSchema = z
  .strictObject({
    runId: safeName,
    attempt: positiveInt,
    session: z.strictObject({
      instructions: z.string().min(1, "must not be empty"),
      skill: safeName,
      model,
      /** OpenCode's variant of the model; absent, the model's own default. */
      thinking: thinking.optional(),
      /** The model the main session moves to when its provider fails it. */
      fallback: modelChoice.optional(),
      contextLimit: positiveInt,
      timeoutSeconds: positiveInt,
      image: sessionImage.optional(),
      preview: previewPorts.optional(),
    }),
    versions: z.array(inputVersion).superRefine((versions, ctx) => {
      const names = versions.map((a) => a.name);
      for (const [i, name] of names.entries())
        if (names.indexOf(name) < i)
          ctx.addIssue({
            code: "custom",
            message: `version name ${name} is repeated`,
            path: [i, "name"],
          });
    }),
    input: z.json(),
    /** Absent for an artifact session; present for a code session. */
    code: codeRequest.optional(),
    readCode: readCodeRequest.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.code !== undefined && value.readCode !== undefined)
      ctx.addIssue({
        code: "custom",
        message: "code and readCode cannot be combined",
      });
    const names = value.readCode?.services ?? [];
    if (new Set(names).size !== names.length)
      ctx.addIssue({
        code: "custom",
        path: ["readCode", "services"],
        message: "service ids must be unique",
      });
  });

export type StepRequest = z.infer<typeof stepRequestSchema>;
