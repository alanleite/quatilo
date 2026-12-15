---
name: plan-evidence
description: Propose the cheapest test of the bet's riskiest assumption and its materials, first version.
---
# Test the riskiest assumption: first version

**Source.** The bet card is the entry of `finishedSteps` whose `step` is `frame`: the values of its approved `fields`, including consolidated answers. The entry whose `step` is `register` holds the idea, as background. Nothing else is needed.

**Fields.** `fields.json` holds five fields, in this order: the three read-only fields you fill, then the two input fields people fill.

- `riskiest-assumption`: the card's approved `riskiest-assumption`.
- `cheapest-test`: the cheapest way to test that assumption in days, without building the product, such as a few user conversations with a script, a fake door, a clickable low-fidelity mockup, a data query or a manual service run by hand, chosen for this assumption. Then, one sentence each, the result that would support the assumption and the result that would refute it.
- `materials`: what people need to run the test, ready to use and short: the conversation script, the low-fidelity variants described screen by screen, or the data query.
- `observed` and `verdict`: copied from `fields` in the request exactly as given, with no value. They must be in `fields.json`.

Do not recommend a decision and do not guess the result: each person records what they observed and their own verdict after the test.

**Questions.** Add no field.

**Files.** Only `fields.json`.
