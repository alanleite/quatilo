# Studio contracts

## Workspace flow

Each step may omit `rule`. Omission means an effective minimum of one person
with no required roles; `rule: { minPeople: 0 }` is invalid. Explicit rules
retain their current meaning. A step with neither start nor revision skill
may declare read-only fields; a step declaring a skill still requires its
revision skill.

## Step read and reaction

The step read returns the effective rule and allowed actions without identifying
whether it was declared. There is no separate continue reaction. A skill-free step offers approve when its required inputs
are filled and refuses revision. Skill-driven input versions still offer
submission for revision, not approval.

The reaction request retains its exact-version and authentication checks.
An accepted approval records `version.approved` with the person and version;
when it meets the effective rule, `step.finished` follows atomically.

## Round input

The established `finishedSteps` structure carries the finished version and
approvals. For a skill-free form, the request includes each counted person's
latest approved snapshot separately and never derives values from drafts.
Keep existing skill-driven requests and audit representations unchanged.
