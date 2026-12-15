---
name: revise-fix-plan
description: Revise the plan of a fix with the comments people gave.
---
# Plan the fix: a revision

**Source.** The last entry of `history` is the version people reviewed: its `fields` with their values and its `comments`, what to change on a field. Earlier entries of `history` are earlier rounds of the same discussion. The bug, the entry of `finishedSteps` whose `step` is `describe`, is background.

**Fields.** Rewrite `cause`, `fix`, `metric`, `rollback`, `services` and `risk-flags`, applying every comment of the last version; keep the value of each field nobody questioned. When two comments disagree, follow the later one. Keep the rules of the first version: one to three sentences each; `fix` is the smallest change; `metric` is measurable and names the value that shows the fix worked; `risk-flags` names each flag that applies among auth, personal data, money and irreversible effect with one sentence why, or that none applies.

**Questions.** Add no field.

**Files.** Only `fields.json`.
