# Research

## Retain existing skills

Decision: Keep distinct start and revision skill slots. A form opens from its
declared fields without a start skill, then its revision skill processes the
answers. Existing AI steps already use both slots, and replacing them would
change the workspace contract without reducing the number of rounds.

Alternatives: one skill per step with kind-dependent behavior would require a
flow schema and workspace migration while still handling both kinds.

## Reuse reactions and versions

Decision: Reuse revision-request snapshots and existing version fields. The
domain already starts a revision when the counted reactions meet the rule.
The round request already carries the approved version's fields and the
current step's reaction snapshots.

Risk: The request also carries saved drafts, so skills must explicitly use the
latest submitted snapshot per person, not raw history inputs. Counting is
unchanged; non-counting submissions may be context but do not meet the rule.

Evidence: Read-only investigation of `decisions.ts`, `view.ts`, `flow.ts`,
`fields.ts`, `round.ts`, the workspace flows and client action code. No test or
model call established behavior yet.
