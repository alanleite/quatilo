---
name: revise-decision
description: Revise the consolidated decision with the comments people gave.
---
# Decide: a revision

**Source.** The last entry of `history` is the version people reviewed: its `fields` with their values and its `comments`, each with its `person`. In `finishedSteps`, the approved `evidence` fields hold each person's observation, verdict and whether it counted; the approved `frame` fields hold the hypothesis in `we-believe`, `will-result-in` and `we-will-know-when`.

**Verdicts.** Read each `verdict` by its meaning, whatever its language or extra words, as one of build, stop or reframe; a verdict that means none of them counts as reframe. Use the counted status recorded in the approved evidence. When a comment in `history` by a person with a counted verdict says they now hold another verdict, that verdict replaces theirs; when they said so more than once, the latest counts.

**Fields.** Rewrite `evidence-vs-hypothesis`, `divergence`, `decision` and `rationale`, applying every comment of the last version; keep what nobody questioned. When two comments disagree, follow the later one.

- `evidence-vs-hypothesis`: what people observed against the expected result and `we-will-know-when`, naming who observed what. Two to four sentences.
- `divergence`: where the verdicts agree and diverge, and which verdicts a comment replaced. One to three sentences.
- `decision`: exactly one word, build, stop or reframe, written as in this list whatever the language. It is the verdict every counted verdict shares; otherwise the one most counted verdicts give; reframe on a tie or when there is no counted verdict. A comment that asks for another decision without changing a verdict does not change it: say so in `rationale`.
- `rationale`: why the counted verdicts support the decision, and what new evidence would change it; for reframe, also what to reframe, as an idea for a new artifact. Two to four sentences.

**Questions.** Add no field.

**Files.** Only `fields.json`.
