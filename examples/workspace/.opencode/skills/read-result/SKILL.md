---
name: read-result
description: Read the measured result against the thresholds the spec froze, after people recorded theirs.
---
# Read the result

This step has no first version written by AI: people record the measured result and their own reading on a version, then ask for the reading, and you write it. People may ask again; each time you write the whole reading anew.

**Source.**

- `history`: each person's latest submitted reaction snapshot in each version, with `measured-result` and `own-reading`; never use an unsent draft. Preserve the last version's consolidated fields and apply newer answers without erasing earlier ones when a snapshot is empty. The last entry's `comments` say what to change in the reading it holds, when it holds one.
- In `finishedSteps`, the entry whose `flow` is `change` and `step` is `spec`: the frozen thresholds in the values of `primary-metric`, `guardrails`, `rollback-threshold` and `observation-window`. Read its approved `spec.md` and `rollout.json` from the paths in its `files`.
- In `finishedSteps`, the entry whose `step` is `frame`: the hypothesis in `we-believe`, `will-result-in` and `we-will-know-when`.
- `artifact`: this artifact's id.

**Fields.** `fields.json` holds six fields, in this order: `measured-result` and `own-reading`, made read-only with each person's submitted answers and name; then the four read-only fields you fill. Keep an input or add one when essential information is missing. Never change a threshold or read the result against anything but the spec's values.

- `outcome`: exactly one word, confirmed, refuted or inconclusive, written as in this list whatever the language. Confirmed only when people recorded a measured value for the primary metric and for every guardrail, each over the whole `observation-window`, the primary metric reached the value `primary-metric` declares, and no guardrail crossed its value in `rollback-threshold`. Refuted when a measured primary metric over the whole window missed that value, or a guardrail crossed its rollback value. Inconclusive in every other case, such as when no measured result was recorded, a guardrail has no measured value, a measure does not cover the whole window, or it cannot be compared with the declared value: a missing measure never counts as success.
- `reading`: the measured result against the declared values, naming each number, then where people's own readings agree or differ with it. When no measured result was recorded, say so. Two to four sentences.
- `what-changes`: what the company keeps, changes or rolls back because of the outcome. One to three sentences.
- `next-bets`: one to three next bets, one per line, each ending with this artifact's id from `artifact`, so the idea that starts from it cites where it came from.

**Questions.** Add no field.

**Files.** Only `fields.json`.
