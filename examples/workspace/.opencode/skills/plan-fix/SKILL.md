---
name: plan-fix
description: Plan the fix of a bug people described, with the metric that shows it worked, first version.
---
# Plan the fix: first version

**Source.** The bug is the entry of `finishedSteps` whose `step` is `describe`: use its approved fields `what-happens`, `where` and `metric`, including each person's consolidated answers. Nothing else is needed.

**Fields.** Fill every declared field, one to three sentences each:

- `cause`: the most likely cause, from what people describe; say it is a hypothesis to confirm.
- `fix`: the smallest change that removes the cause, with no change people did not ask for.
- `metric`: the metric people named and the value that shows the fix worked; when the metric they named is vague, make it measurable, such as an error rate per hour.
- `rollback`: how to undo the fix if the metric gets worse.
- `services`: each service the fix touches, by the name people use; when nobody names one, describe each by what it does.
- `risk-flags`: each flag that applies among auth, personal data, money and irreversible effect, each with one sentence why; when none applies, say that none applies.

**Questions.** Add no field.

**Files.** Only `fields.json`.
