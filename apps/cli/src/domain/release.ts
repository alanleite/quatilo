import { z } from "zod";
import { stableVersionPattern } from "./version";

export type UpgradePhase =
  | "prepared"
  | "drained"
  | "migrating"
  | "switched"
  | "healthy"
  | "restoring"
  | "restored"
  | "recovery-failed";

const transitions: Readonly<Record<UpgradePhase, readonly UpgradePhase[]>> = {
  prepared: ["drained", "restoring"],
  drained: ["migrating", "restoring"],
  migrating: ["switched", "restoring"],
  switched: ["healthy", "restoring"],
  healthy: [],
  restoring: ["restored", "recovery-failed"],
  restored: [],
  "recovery-failed": ["restoring"],
};

export function nextPhase(
  current: string,
  next: UpgradePhase,
): UpgradePhase | "invalid" {
  if (!Object.hasOwn(transitions, current)) return "invalid";
  return transitions[current as UpgradePhase].includes(next) ? next : "invalid";
}

const identity = z.strictObject({
  path: z.string().refine(
    (value) =>
      value.startsWith("/") &&
      !value.includes("\0") &&
      value
        .slice(1)
        .split("/")
        .every((part) => part !== "" && part !== "." && part !== ".."),
  ),
  schema: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  commit: z
    .string()
    .regex(/^[0-9a-f]{40}$/)
    .nullable(),
});

const installed = identity.extend({
  version: z.string().regex(stableVersionPattern).nullable(),
  timestamp: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/),
});

/** The installed version as its retained index identifies it; the journal keeps only `path`, `schema` and `commit`. */
export type InstalledVersion = z.infer<typeof installed>;

export function parseInstalledIdentity(raw: unknown): InstalledVersion | null {
  const parsed = installed.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const journalSchema = z.strictObject({
  version: z.literal(1),
  previous: identity,
  candidate: identity,
  forceUpgrade: z.boolean(),
  forceRollback: z.boolean(),
  fenceToken: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .nullable(),
  phase: z.enum([
    "prepared",
    "drained",
    "migrating",
    "switched",
    "healthy",
    "restoring",
    "restored",
    "recovery-failed",
  ]),
});

export type UpgradeJournal = z.infer<typeof journalSchema>;

export function parseJournal(raw: unknown): UpgradeJournal | null {
  const parsed = journalSchema.safeParse(raw);
  if (
    !parsed.success ||
    parsed.data.previous.path === parsed.data.candidate.path
  )
    return null;
  return parsed.data;
}

export function advanceJournal(
  journal: UpgradeJournal,
  phase: UpgradePhase,
): UpgradeJournal | null {
  return nextPhase(journal.phase, phase) === "invalid"
    ? null
    : { ...journal, phase };
}

export function recoveryAction(
  journal: UpgradeJournal,
): "restore" | "verify-candidate" | "verify-previous" | "operator-recovery" {
  if (journal.phase === "migrating") return "operator-recovery";
  if (journal.phase === "healthy") return "verify-candidate";
  if (journal.phase === "restored") return "verify-previous";
  return "restore";
}
