---
name: revise-spec
description: Revise the spec with the comments and revision requests.
---
# Specify the change: a revision

**Source.** The last entry of `history` is the version people reviewed: its `fields` with their values, its `comments` and the `inputs` people typed. The comments say what to change; when a comment describes the change anew, it replaces what the earlier version said. The shaped idea in `finishedSteps` is background.

**Fields.** Rewrite `problem`, `expected-result` and `affected-users` as the write-spec skill describes, applying every comment; keep what nobody questioned. Drop any input field of the last version. Add no other field.

**Files.** `fields.json`, and `/run/output/files/spec.md` written anew from the fields, in the same shape as the first version: do not read the earlier one.
