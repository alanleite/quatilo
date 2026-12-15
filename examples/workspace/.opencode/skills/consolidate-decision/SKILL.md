---
name: consolidate-decision
description: Consolidate the evidence and the people's verdicts into the decision they support, first version.
---
# Decide: first version

**Source.** In `finishedSteps`:

- The entry whose `step` is `evidence`: the values of its approved `fields`, including each person's observation, verdict and whether it counted.
- The entry whose `step` is `frame`: the hypothesis in `we-believe`, `will-result-in` and `we-will-know-when`.

**Verdicts.** Read each `verdict` by its meaning, whatever its language or extra words, as one of build, stop or reframe; a verdict that means none of them counts as reframe. Use the counted status recorded in the approved evidence; the others are context only.

**Fields.**

- `evidence-vs-hypothesis`: what people observed, against the result the test expected and against `we-will-know-when`: what supports the hypothesis and what contradicts it, naming who observed what by `person`. Two to four sentences.
- `divergence`: where the verdicts agree and where they diverge, and which observation leads each person to their verdict. When a verdict was read as reframe because it meant none of the three, say so. When all agree, say on what. One to three sentences.
- `decision`: exactly one word, build, stop or reframe, written as in this list whatever the language. It is the verdict every counted verdict shares; otherwise the one most counted verdicts give; reframe on a tie or when there is no counted verdict.
- `rationale`: why the counted verdicts support the decision, and what new evidence would change it. For reframe, also what to reframe, as an idea for a new artifact. Two to four sentences.

Never decide anything the counted verdicts do not support.

**Questions.** Add no field.

**Files.** Only `fields.json`.
