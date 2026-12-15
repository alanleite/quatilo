---
name: reshape-idea
description: Revise the shaped idea with the answers and comments people gave.
---
# Shape the idea: a revision

**Source.** The last entry of `history` is the version people reviewed: its `fields` with their values, the `inputs` people typed (the answers to its questions) and the `comments` (what to change). The idea itself is in `finishedSteps`, step `describe`.

**Fields.** Rewrite `problem`, `audience` and `value`, applying every answer and every comment; keep what nobody questioned. One or two sentences each.

**Questions.** Drop every input field of the last version: its answer is now in the values. Add a new question only when something important is still unclear, at most one, as the start skill describes: component `text`, `readOnly: false`, `required: true`.

**Files.** Only `fields.json`.
