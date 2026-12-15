---
name: write-spec
description: Write a spec from the artifact's shaped idea.
---
# Specify the change: first version

**Source.** The finished step `shape` in `finishedSteps`: its fields `problem`, `audience` and `value` with their values, and the answers to its questions in `approvals[].snapshot`. Nothing else is needed.

**Fields.**

- `problem`: the problem this change solves, from the shaped idea, in one to three sentences.
- `expected-result`: what people can do or see once the change is done, in one to three sentences.
- `affected-users`: a number only when the source states or clearly implies a count; otherwise leave it without a value.

Add no other field.

**Files.** `fields.json`, and `/run/output/files/spec.md`: a Markdown spec with the title `# <the change in a few words>` and the sections `## Problem`, `## Expected result` and `## Affected users` (the number, or "Not estimated."), with the same text as the fields.
