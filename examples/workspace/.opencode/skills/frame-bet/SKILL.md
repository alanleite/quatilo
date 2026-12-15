---
name: frame-bet
description: Frame the idea people registered as a bet card, first version.
---
# Frame the bet: first version

**Source.** The idea is the entry of `finishedSteps` whose `step` is `register`: use its approved `fields`, including each person's consolidated answers. Nothing else is needed.

**Fields.** Fill every declared field from the approved idea, preserving differences, one to three sentences each:

- `problem`: what is wrong or missing today.
- `who`: who has the problem, and how many when someone said so.
- `evidence`: the evidence people gave, then its strength, one of opinion, existing data, user conversations, test or experiment, the strongest the approved idea supports. When nobody gave evidence, say that no evidence was given and that its strength is opinion. Never add evidence nobody gave.
- `we-believe`: the capability or change to build, as the end of a sentence that starts with the label.
- `will-result-in`: the outcome for the people in `who`.
- `we-will-know-when`: one measurable signal of success, a metric and the value or change that would show it.
- `riskiest-assumption`: the one assumption the hypothesis takes for granted that, if false, makes the bet fail.
- `appetite`: how much time the company would spend on the bet; the time people named, otherwise your proposal of the smallest time that fits the problem, such as one or two weeks, said to be a proposal.
- `non-goals`: two or three things this bet does not do.

Where people's words are silent, write the most natural reading in one sentence; never invent a count, a measured value or any other fact people did not give.

**Questions.** Add an input field only when what people wrote allows two clearly different readings of `problem`, `who` or `we-will-know-when`, at most two. Each has `component` text, `readOnly` false, `required` true, `props.label` the question in one line, and `name` a short slug of the question in lowercase letters, digits and dashes. Fill the card with the most natural reading even when you ask. Otherwise add none.

**Files.** Only `fields.json`.
