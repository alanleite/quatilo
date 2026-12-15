// How a session step ended: its `outcome.json`, where anything missing or
// malformed is a failure (docs/architecture/orchestrator.md, "How a step
// ends"; specs/016-orchestrator/contracts/session.md).
import { z } from "zod";

export const outcomeFile = "outcome.json";

export type Need = "decision" | "input" | "plan-change";

export type StepOutcome =
  | Readonly<{ outcome: "done" }>
  | Readonly<{ outcome: "failed"; reason: string }>
  | Readonly<{ outcome: "needs"; need: Need; reason: string }>;

const reason = z.string().trim().min(1);

const outcomeSchema = z.discriminatedUnion("outcome", [
  z.strictObject({ outcome: z.literal("done") }),
  z.strictObject({ outcome: z.literal("failed"), reason }),
  z.strictObject({
    outcome: z.literal("needs"),
    need: z.enum(["decision", "input", "plan-change"]),
    reason,
  }),
]);

const failed = (why: string): StepOutcome => ({
  outcome: "failed",
  reason: why,
});

/** What the Orchestrator observed of a step's attempt end. */
export type AttemptObserved =
  | Readonly<{ kind: "given-up"; diagnostic: string | null }>
  | Readonly<{ kind: "not-succeeded"; diagnostic: string | null }>
  | Readonly<{ kind: "no-outcome-file" }>
  | Readonly<{ kind: "outcome-unreadable"; why: string }>
  | Readonly<{ kind: "outcome-text"; text: string }>;

/** The step's outcome; unknown is never done. */
export function outcomeOf(observed: AttemptObserved): StepOutcome {
  switch (observed.kind) {
    case "given-up":
      return failed(
        `the session's work item was given up after its attempts${observed.diagnostic === null ? "" : ` (${observed.diagnostic})`}`,
      );
    case "not-succeeded":
      return failed(
        `the session did not succeed${observed.diagnostic === null ? "" : ` (${observed.diagnostic})`}`,
      );
    case "no-outcome-file":
      return failed(`the session wrote no ${outcomeFile}`);
    case "outcome-unreadable":
      return failed(`${outcomeFile} cannot be read: ${observed.why}`);
    case "outcome-text": {
      let parsed: unknown;
      try {
        parsed = JSON.parse(observed.text);
      } catch {
        return failed(`${outcomeFile} is not JSON`);
      }
      const checked = outcomeSchema.safeParse(parsed);
      if (!checked.success)
        return failed(`${outcomeFile} is not a valid outcome`);
      return checked.data;
    }
  }
}
