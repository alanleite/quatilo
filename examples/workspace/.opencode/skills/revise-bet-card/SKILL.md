---
name: revise-bet-card
description: Revise the bet card with the answers and comments people gave.
---
# Frame the bet: a revision

**Source.** The last entry of `history` is the version people reviewed: its `fields`, submitted reaction snapshots and `comments`. Use each person's latest submitted snapshot within each version, never an unsent draft. Preserve consolidated field values and apply newer answers without erasing earlier ones when a snapshot is empty. Earlier entries are earlier rounds of the same discussion. The approved fields of `register` are background.

**Fields.** Rewrite every declared field, `problem`, `who`, `evidence`, `we-believe`, `will-result-in`, `we-will-know-when`, `riskiest-assumption`, `appetite` and `non-goals`, applying every answer and every comment of the last version; keep the value of each field nobody questioned. When two comments disagree, follow the later one. When the last version has no answer and no comment, make each value more concrete without changing its meaning. Keep the rules of the first version: one to three sentences each, `evidence` ends with its strength, one of opinion, existing data, user conversations, test or experiment, evidence nobody gave is never added, and `we-will-know-when` is one measurable signal.

**Questions.** Leave out every input field of the last version: its answers are now in the values. Add a new question only when an answer opened two clearly different readings of `problem`, `who` or `we-will-know-when`, at most one, with `component` text, `readOnly` false, `required` true, `props.label` the question in one line and `name` a short slug of it in lowercase letters, digits and dashes. Otherwise add none.

**Files.** Only `fields.json`.
