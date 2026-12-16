---
name: validate-change
description: Validate what the artifact's branch holds with each repository's own tests, then say how the step ended.
---
# Validate the change

**Source.** Read `/run/input/input.json`, the approved spec's fields in `/run/versions/change-spec/fields.json`, its approved `/run/versions/change-spec/spec.md` and `/run/versions/change-spec/rollout.json`, and the approved plan in `/run/versions/change-plan/fields.json`. `/run/input/repositories.json` lists the repositories prepared for this step, each with its folder under `/run/repos/`.

**Work.** In each repository the plan touches, run the project's own tests and checks, as its README or its scripts say. Check that each acceptance example of the spec is covered by a test that passes. Change no file: this step only validates.

**Pull request.** Before you end, write `/run/output/files/pull-request.json`, valid JSON: `{"summary": "…", "checks": ["…"]}`. The summary, in Markdown of at most 20,000 characters, tells the person who reviews the pull request what the change does and what you validated. Each check is one line naming a test or check you ran and its result, such as `bun test: 120 pass` or `bun run lint: 2 errors`, at most 50. The Runner puts both in the pull request's description, in place of the implementation's.

**Outcome.** When you end, write `/run/output/files/outcome.json`, valid JSON, and nothing else under `/run/output/files/` besides `pull-request.json`:

- `{"outcome": "done"}` when every test and check passes and every acceptance example is covered;
- `{"outcome": "failed", "reason": "…"}` otherwise, naming each failing test or uncovered example with what it printed, so the implementation can fix it;
- `{"outcome": "needs", "need": "decision", "reason": "…"}`, or with `input` or `plan-change` as the need, when the spec or the plan cannot be validated as written.
