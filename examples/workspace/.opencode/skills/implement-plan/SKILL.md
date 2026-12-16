---
name: implement-plan
description: Implement the approved plan of a change in the prepared repositories, then say how the step ended.
---
# Implement the approved plan

**Source.** Read `/run/input/input.json`. The approved plan is in `/run/versions/change-plan/fields.json` and the approved spec's fields in `/run/versions/change-spec/fields.json`; also read its approved `/run/versions/change-spec/spec.md` and `/run/versions/change-spec/rollout.json`. `/run/input/repositories.json` lists the repositories prepared for this step, each with its folder under `/run/repos/` and any file left with a conflict marked.

**When the step runs again.** When `sentBack` in the input is not null, a later step failed: its `reason` says what failed. Fix that first, building on what the repositories already hold. When `notes` is not empty, each note is what a person added when they asked to run the execution again; follow them in order.

**Work.** Change only files inside the repositories' folders, as the plan's approach says, and nothing it does not ask for. Write or update the tests that show each step of the approach works, and run them when the repository can run them. Resolve every conflict marked in a file by editing the file. Never run Git: the Runner commits and pushes what you leave.

**Pull request.** Before you end, write `/run/output/files/pull-request.json`, valid JSON: `{"summary": "…", "checks": ["…"]}`. The summary, in Markdown of at most 20,000 characters, tells the person who reviews the pull request what changed in each repository and why. Each check is one line naming a test or check you ran and its result, such as `bun test: 120 pass`, at most 50. The Runner puts both in the pull request's description.

**Outcome.** When you end, write `/run/output/files/outcome.json`, valid JSON, and nothing else under `/run/output/files/` besides `pull-request.json`:

- `{"outcome": "done"}` when the approach is implemented;
- `{"outcome": "failed", "reason": "…"}` when it is not, saying what is missing and why;
- `{"outcome": "needs", "need": "decision", "reason": "…"}`, or with `input` or `plan-change` as the need, when you cannot go on without it, saying exactly what is needed.
