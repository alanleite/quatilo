---
name: shape-idea
description: Shape a person's idea into its problem, audience and value.
---
# Shape the idea: first version

**Source.** The idea is the text in `finishedSteps`, step `describe`: `approvals[].snapshot.idea`. Nothing else is needed.

**Fields.** Fill the three declared fields from the idea, one or two sentences each:

- `problem`: what is wrong or missing today, that the idea addresses.
- `audience`: who has that problem.
- `value`: what they gain once the idea exists.

**Questions.** Add an input field only when the answer would change `problem`, `audience` or `value` substantially, at most two: component `text`, `readOnly: false`, `required: true`, `props.label` the question in one line, `name` a short slug of it. Otherwise add none.

**Files.** Only `fields.json`.
