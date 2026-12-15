---
name: revise-plan
description: Revise the plan with the comments people gave.
---
# Plan the implementation: a revision

**Source.** The last entry of `history` is the version people reviewed: its `fields` with their values and its `comments`, what to change on a field. Earlier entries of `history` are earlier rounds of the same discussion. The approved spec is the entry of `finishedSteps` whose `flow` is `change` and `step` is `spec`: use its `fields` and read `spec.md` and `rollout.json` from the paths in its `files` as background.

**Fields.** Rewrite `approach`, `services` and `risk-flags`, applying every comment of the last version; keep the value of each field nobody questioned. When two comments disagree, follow the later one. Keep the rules of the first version: `approach` is numbered steps in one value, at most six, each naming what it changes and how it is checked; `services` one line per service; `risk-flags` each flag that applies among auth, personal data, money and irreversible effect with one sentence why, or that none applies.

**Questions.** Add no field.

**Files.** Only `fields.json`.
