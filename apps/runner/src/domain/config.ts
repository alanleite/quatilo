import { previewHostAddress } from "@quatilo/contracts";
import { z } from "zod";
import { runnerNamePattern } from "./identity.ts";

const hostPath = z
  .string()
  .refine((value) => value.startsWith("/"), "must be an absolute path")
  .refine((value) => !value.includes(","), "must not contain a comma");

const positiveInt = z.number().int().positive();

export /** An image pinned by digest, so a run starts only that content (spec 005, FR-026). */
const pinnedImage = z
  .string()
  .regex(
    /^[^\s@]+@sha256:[0-9a-f]{64}$/,
    "must be pinned by digest: <repository>@sha256:<64 hexadecimal characters>",
  );

const runnerConfigSchema = z
  .strictObject({
    /** The Runner's name; without it, the hostname's first label (spec 006, FR-002). */
    name: z
      .string()
      .regex(
        runnerNamePattern,
        "must be lowercase letters, digits and hyphens, 1 to 63 characters, starting and ending with a letter or digit",
      )
      .optional(),
    image: pinnedImage,
    runsFolder: hostPath,
    credentialsFolder: hostPath,
    previewHost: previewHostAddress.optional(),
    timeoutCeilingSeconds: positiveInt.default(3600),
    cpus: z.number().positive().default(2),
    memoryMiB: positiveInt.default(4096),
    processLimit: positiveInt.default(512),
    runsAtOnce: positiveInt.default(2),
    stopGraceSeconds: positiveInt.default(10),
    unreachableGraceSeconds: positiveInt.default(60),
    /** The work queue's settings, used by `serve` only (spec 005, data-model.md). */
    leaseSeconds: positiveInt.default(120),
    renewSeconds: positiveInt.default(30),
    attemptLimit: positiveInt.default(3),
    pollSeconds: positiveInt.default(1),
    /**
     * Code sessions (spec 015): the code host token's file, the cached clones
     * and the code host's API. Without it, every code request is refused.
     */
    code: z
      .union([
        z.strictObject({
          tokenFile: hostPath,
          cacheFolder: hostPath,
          apiUrl: z
            .url({
              protocol: /^https?$/,
              error: "must be an http or https URL",
            })
            .default("https://api.github.com"),
        }),
        z.strictObject({
          app: z.strictObject({
            appId: z.string().regex(/^\d+$/),
            installationId: z.string().regex(/^\d+$/),
            privateKeyFile: hostPath,
          }),
          cacheFolder: hostPath,
          apiUrl: z
            .url({
              protocol: /^https?$/,
              error: "must be an http or https URL",
            })
            .default("https://api.github.com"),
        }),
      ])
      .optional(),
  })
  .refine((config) => 2 * config.renewSeconds < config.leaseSeconds, {
    message: "twice renewSeconds must be below leaseSeconds",
    path: ["renewSeconds"],
  });

export type RunnerConfig = Readonly<z.infer<typeof runnerConfigSchema>>;

export type ConfigRefused = Readonly<{
  kind: "config-refused";
  problems: readonly string[];
}>;

export const isConfigRefused = (value: unknown): value is ConfigRefused =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "config-refused";

export function validateConfig(raw: unknown): RunnerConfig | ConfigRefused {
  const parsed = runnerConfigSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return {
    kind: "config-refused",
    problems: parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
    ),
  };
}
