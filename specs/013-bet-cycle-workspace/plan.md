# Implementation Plan: The standard workspace carries the bet cycle

**Branch**: `013-bet-cycle-workspace` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

## Summary

Replace the two example flows with five YAML files and their skills in `examples/workspace`, check them with the example workspace test, and change Studio's end-to-end test to run `idea` then `bet` with two accounts. No code of any component changes; the catalog, the team, `studio.yaml` and `opencode.json` stay as they are.

## Technical Context

**Language/Version**: YAML flows and Markdown skills, read by Studio and by OpenCode in the Runner's session; the tests are TypeScript on Bun.

**Primary Dependencies**: none added.

**Storage**: none changed.

**Testing**: `apps/studio/test/example-workspace.test.ts` (fast, no model); `apps/studio/test/integration/studio.e2e.test.ts` (paid, OpenRouter, `openrouter/anthropic/claude-haiku-5.5` from `studio.yaml`), counted in `scripts/paid-requests.ts`.

**Constraints**: the paid ceiling of 60 requests per full check, with 50 to 53 counted in the last full checks on `main`, the current end-to-end test's two rounds among them, so this spec's three rounds are measured in the full check, not estimated; the skills work with `instructions()` in `apps/studio/src/domain/round.ts` as it is on `main`, and with the request it builds (`kind`, `artifact`, `step`, `catalog`, `fields`, `finishedSteps` with each step's `flow`, `step`, `fields` and `approvals[].snapshot`, `history` with `inputs`, `comments` and `reactions`, `problems`).

## Constitution Check

- I. Platform, Not Methodology: pass. The cycle is example configuration a company edits; Studio still knows no flow by name, and the tests that use the example workspace check files, not code paths.
- II. AI Builds, People Decide: pass. Every step finishes by a person's approval; verdicts are people's inputs, and no AI field decides before them.
- IV. Deterministic Validation: pass. The example workspace test and the end-to-end test assert structure, visibility and facts; the spec of `change` carries a primary metric, guardrails and a rollback threshold, and `fix` names a metric.
- VIII. Evidence Over Claims: pass. Status says which flows run on a model in a test and which are checked as files only.
- IX. Simplicity: pass. No new mechanism; three rounds in the paid test instead of more.

## Design

**Flows** (`examples/workspace/flows/{idea,bet,change,learning,fix}.yaml`), fields by name, read-only (RO) or input (IN), required (req):

| Flow.step | Skills | Fields | Rule |
| --------- | ------ | ------ | ---- |
| `idea.register` | none | IN `seen` req, `who` req, `evidence`, `evidence-strength` (text) | 1, product |
| `idea.frame` | `frame-bet`, `revise-bet-card` | RO req `problem`, `who`, `evidence`, `we-believe`, `will-result-in`, `we-will-know-when`, `riskiest-assumption`, `appetite` (text), `non-goals` | 1, product |
| `bet.evidence` | `plan-evidence`, `revise-evidence` | RO req `riskiest-assumption`, `cheapest-test`, `materials`; IN req `observed`, `verdict` (text) | 2, product and engineering |
| `bet.decision` | `consolidate-decision`, `revise-decision` | RO req `evidence-vs-hypothesis`, `divergence`, `decision` (text), `rationale` | 2, product and engineering |
| `change.spec` | `write-spec`, `revise-spec` | RO req `what-changes`, `primary-metric`, `guardrails`, `rollback-threshold`, `observation-window` (text), `acceptance-examples`, `non-goals`, `irreversible-effects`, `experiment` | 2, product and engineering |
| `change.plan` | `write-plan`, `revise-plan` | RO req `approach`, `services`, `risk-flags` | 1, engineering |
| `learning.read` | revision `read-result` only | IN `measured-result`, `own-reading`; RO `outcome` (text), `reading`, `what-changes`, `next-bets` | 1, product |
| `fix.describe` | none | IN req `what-happens`, `where`, `metric` (text) | 1 |
| `fix.plan` | `plan-fix`, `revise-fix-plan` | RO req `cause`, `fix`, `metric`, `rollback`, `services`, `risk-flags` | 1, engineering |

Every field not marked text is a `textarea`. `irreversible-effects` names, for each effect, the person or role who acts if it goes wrong. `decision` and `outcome` hold exactly one word of their label, as written there; the skills name these words in a list. Studio refuses a required read-only field in a step without a start skill, so `learning.read`'s read-only fields are optional and its skill fills them all.

**Skills** (`examples/workspace/.opencode/skills/<name>/SKILL.md`): the six earlier skills are replaced; `write-spec`, `revise-spec`, `write-plan` and `revise-plan` keep their names with new text. Each follows one outline, taken from spec 012's experiment and made self-contained: a title naming the step and whether it writes the first version or a revision; **Language**: write values and question labels in the language people wrote in the artifact's inputs and comments, keep declared labels; **Source**: the exact entries of the request to read and that nothing else is needed; **Fields**: each field the step declares with what it holds and how long; **Questions**: when it may add an input and its exact shape, or that it adds none; a revision skill says, within **Source**, **Fields** and **Questions**, that the last entry of `history` is the reviewed version, to apply each comment and answer, keep what nobody questioned and leave out the question inputs of the last version; **Files**: only `fields.json`, with exactly which fields and keys it holds, then reply done. `read-result`, the only skill of a step without a start skill, opens with one paragraph saying so. No skill names another skill, and none quotes a sentence to copy into a value. The language rule is repeated in each skill because no workspace `AGENTS.md` exists on `main`; when spec 012 moves Studio's instructions into the workspace, it may move the shared lines out of each skill.

**Example workspace test** (`apps/studio/test/example-workspace.test.ts`): expects the five flow ids and the requirements chain; for every step, its fields as `name component RO|IN req|opt` strings, its skills and its rule, compared with an expected table equal to the design table above; for each skill a step names, the folder exists, its front matter name equals the folder, it has the headings Language, Source, Fields, Questions and Files, names `fields.json`, names every read-only field of the step by its name in backticks, and names no other skill folder of the workspace.

**End-to-end test** (`apps/studio/test/integration/studio.e2e.test.ts`): adds the account `bea` (engineering) beside `ana` (product); checks that `bet` is refused on a new artifact; runs `register` (bea fills it and approves, and the step stays open; ana fills hers and approves) → `frame` (answers any required inputs AI added, then approves) → starts `bet` on the artifact → `evidence` (ana saves her inputs; bea reads the step and sees her own inputs empty and none of ana's values; bea saves hers; both approve) → `decision` (ana approves and the step stays open; bea approves and the flow run finishes). It asserts each flow run's Studio facts in order. Three paid rounds instead of two.

## Project Structure

```text
specs/013-bet-cycle-workspace/  spec.md, plan.md, tasks.md
examples/workspace/flows/       idea.yaml, bet.yaml, change.yaml, learning.yaml, fix.yaml
examples/workspace/.opencode/skills/  frame-bet, revise-bet-card, plan-evidence, revise-evidence,
                                consolidate-decision, revise-decision, write-spec, revise-spec,
                                write-plan, revise-plan, read-result, plan-fix, revise-fix-plan
examples/workspace/README.md
apps/studio/test/example-workspace.test.ts
apps/studio/test/integration/studio.e2e.test.ts
docs/product/workspace.md, docs/status/build.md, docs/contributing/how-we-work.md, apps/studio/AGENTS.md
```

## Complexity Tracking

None.
