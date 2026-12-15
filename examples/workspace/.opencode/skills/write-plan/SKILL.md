---
name: write-plan
description: Write a plan proportional to the approved thin spec, first version.
---
# Plan the implementation: first version

**Source.** The approved spec is the entry of `finishedSteps` whose `flow` is `change` and `step` is `spec`: use its `fields` and read `spec.md` and `rollout.json` from the paths in its `files`. The bet card, the entry whose `step` is `frame`, is background. Nothing else is needed.

**Fields.** Fill the three declared fields:

- `approach`: how the change will be built, as numbered steps in one value, proportional to the spec: two or three for a small change, at most six. Each step names what it changes and how it is checked. Add nothing the spec does not ask for.
- `services`: each service the change touches, by the name the spec or the bet uses; when no source names one, describe each by what it does. One line each.
- `risk-flags`: each flag that applies among auth, personal data, money and irreversible effect, each with one sentence why; when none applies, say that none applies.

**Questions.** Add no field.

**Files.** Only `fields.json`.
