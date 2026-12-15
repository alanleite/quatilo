---
name: write-spec
description: Write the thin spec of the change from the approved bet, first version.
---
# Write the thin spec: first version

**Language.** Keep the words MUST and MUST NOT in capitals, in English.

**Source.** In `finishedSteps`:

- The entry whose `step` is `frame`: the bet card, in the values of its `fields`.
- The entry whose `step` is `evidence`: its approved fields, including the test and what each person observed.
- The entry whose `step` is `decision`: the values of `decision` and `rationale`.

Use only these approved inputs and any submitted answers from this step's `history`. Never invent a missing value, infer an absence, or treat an assumption as an approval.

**Fields.** Fill every declared field. State the change, never how to implement it, and add nothing the bet did not include.

- `what-changes`: what people can do or see once the change is live, from `we-believe` and `will-result-in`, in two or three sentences. When the value of `decision` is stop or reframe, begin with one sentence saying that the bet's recorded decision was that word, not build.
- `primary-metric`: one metric, how it is measured, and the value that confirms the hypothesis, from `we-will-know-when`.
- `guardrails`: one to three metrics that must not get worse, each with the direction that counts as worse.
- `rollback-threshold`: for the primary metric and for each guardrail, the value at which the change is rolled back.
- `observation-window`: how long the change is observed before its result is read, such as fourteen days.
- `acceptance-examples`: three to six examples, one per line, each beginning with MUST or MUST NOT and describing behavior a person can observe.
- `non-goals`: the card's non-goals, and anything the evidence ruled out.
- `irreversible-effects`: each effect that cannot be rolled back, such as a data migration, a message sent or a payment, each with the person or role who acts if it goes wrong. When there is none, say there is none.
- `experiment`: how the change launches so it can be measured: who sees it, such as everyone, a share of users or one group, compared with whom, and for how long.
- `mockup`: for a change people see in an interface, set the value to `mockup.html`. Otherwise leave it without a value.

**Questions.** If an essential value is missing or ambiguous, add a specific required editable input asking for it, and ask people to request revision and answer it. Use each person's latest submitted reaction snapshot within each version, not unsent drafts; an empty snapshot does not erase earlier answers. A version with an input cannot be approved. Never invent a value, including a zero or empty list, to complete the rollout.

**Files.** In the same `output`, write `fields.json`, `spec.md` and `rollout.json`. `spec.md` is a nonempty UTF-8 narrative of the declared fields, consistent with their values. `rollout.json` is UTF-8 JSON with exactly these required keys and no others:

- `version`: the integer 1; `area` and `service`: workspace safe names; `environment` and `flag`: nonempty strings.
- `experiment`: exactly `name`, `variants`, `allocations` and `treatment`. Names are nonempty strings; `variants` has exactly two distinct names, control first and treatment second; `allocations` has two positive integers below 100 totaling 100; `treatment` equals the second variant.
- `productMetric`: exactly `name`, `minimumSample` and `anomalyRules`. `protectionMetrics` is a nonempty array of objects with those same keys plus `worseWhen` and `absoluteLimit`. Metric names are nonempty and unique across both. `minimumSample` is a nonnegative integer; `anomalyRules` is an array of unique nonempty strings, empty only when explicitly declared none. `worseWhen` is `higher` or `lower`; `absoluteLimit` is a finite nonnegative number, the absolute treatment-minus-control difference for `higher` or control-minus-treatment for `lower`.
- `minimumWindowDays` and `checkEveryHours`, or `minimumWindowMinutes` and `checkEveryMinutes`: one complete pair of positive integers; `decisionCriteria`: a nonempty string; `irreversibleEffects`: an array of objects with exactly nonempty `description` and `responsible` strings, empty only when explicitly declared none.

If any required value is missing or ambiguous, do not fabricate a valid `rollout.json`: write a JSON object containing only known values and leave the specific editable input in `fields.json` for a person to answer and request revision. Do not imply the incomplete pair is approved. After the answers suffice, write a complete valid pair consistent with each other and with `fields.json`.

When `mockup` has a value, write `mockup.html` in this version's output files. Make it one standalone HTML page with inline CSS and no scripts, forms or external resources. Show only the proposed change from the spec, using fictional sample data if needed.
