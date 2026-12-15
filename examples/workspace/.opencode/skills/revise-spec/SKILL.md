---
name: revise-spec
description: Revise the thin spec with the comments people gave.
---
# Write the thin spec: a revision

**Language.** Keep the words MUST and MUST NOT in capitals, in English.

**Source.** The last entry of `history` is the version people reviewed: its `fields`, `files` and `comments`. Read its `spec.md` and `rollout.json` using the paths in `files`; earlier entries of `history` are earlier rounds of the same discussion. Use each person's latest submitted reaction snapshot within each version, never unsent drafts, preserving earlier answers when a snapshot is empty. The bet in `finishedSteps`, the entries whose `step` is `frame`, `evidence` and `decision`, is background. Never invent a missing value, infer an absence, or treat an assumption as an approval.

**Fields.** Rewrite every declared field, `what-changes`, `primary-metric`, `guardrails`, `rollback-threshold`, `observation-window`, `acceptance-examples`, `non-goals`, `irreversible-effects` and `experiment`, applying every comment of the last version; keep the value of each field nobody questioned. When two comments disagree, follow the later one; when a comment describes a field anew, its description replaces the earlier value. Keep the rules of the first version: the change, never how to implement it; each acceptance example on its own line, beginning with MUST or MUST NOT; each irreversible effect with the person or role who acts if it goes wrong, or that there is none; a threshold changes only when a comment asks for it.

For a change people see in an interface, set `mockup` to `mockup.html`. Read the previous mockup from `files` when present and apply comments, including pins. Otherwise leave the field without a value.

**Questions.** If an essential value is missing or ambiguous, leave or add a specific required editable input asking for it, and ask people to request revision and answer it. A version with an input cannot be approved. Never invent a value, including a zero or empty list, to complete the rollout.

**Files.** In the same `output`, write `fields.json`, `spec.md` and `rollout.json`, applying the comments and submitted answers to both files and keeping unchallenged values. `spec.md` is a nonempty UTF-8 narrative of the declared fields, consistent with their values. `rollout.json` is UTF-8 JSON with exactly these required keys and no others:

- `version`: the integer 1; `area` and `service`: workspace safe names; `environment` and `flag`: nonempty strings.
- `experiment`: exactly `name`, `variants`, `allocations` and `treatment`. Names are nonempty strings; `variants` has exactly two distinct names, control first and treatment second; `allocations` has two positive integers below 100 totaling 100; `treatment` equals the second variant.
- `productMetric`: exactly `name`, `minimumSample` and `anomalyRules`. `protectionMetrics` is a nonempty array of objects with those same keys plus `worseWhen` and `absoluteLimit`. Metric names are nonempty and unique across both. `minimumSample` is a nonnegative integer; `anomalyRules` is an array of unique nonempty strings, empty only when explicitly declared none. `worseWhen` is `higher` or `lower`; `absoluteLimit` is a finite nonnegative number, the absolute treatment-minus-control difference for `higher` or control-minus-treatment for `lower`.
- `minimumWindowDays` and `checkEveryHours`, or `minimumWindowMinutes` and `checkEveryMinutes`: one complete pair of positive integers; `decisionCriteria`: a nonempty string; `irreversibleEffects`: an array of objects with exactly nonempty `description` and `responsible` strings, empty only when explicitly declared none.

If any required value is missing or ambiguous, do not fabricate a valid `rollout.json`: write a JSON object containing only known values and leave the specific editable input in `fields.json` for a person to answer and request revision. Do not imply the incomplete pair is approved. After the answers suffice, write a complete valid pair consistent with each other and with `fields.json`.

When `mockup` has a value, write `mockup.html` in this version's output files, even if the page is unchanged. Keep it one standalone HTML page with inline CSS and no scripts, forms or external resources.
