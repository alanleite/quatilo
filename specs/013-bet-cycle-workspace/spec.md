# Feature Specification: The standard workspace carries the bet cycle

**Feature Directory**: `specs/013-bet-cycle-workspace`

**Created**: 2026-12-08

**Status**: Implemented

**Input**: User description (translated from Portuguese and condensed): "The standard workspace carries the bet cycle. Implement what is possible with what exists today, without evolving Studio or building the Orchestrator: only workspace configuration in `examples/workspace` (flows, skills, catalog entries if any, teams), no Studio or app code. Replace the example flows with the cycle, with fixed names: flows `idea` (steps `register`, `frame`), `bet` (steps `evidence`, `decision`; requires `idea`), `change` (steps `spec`, `plan`; requires `bet`), `learning` (step `read`; requires `change`), and the fast lane `fix` (steps `describe`, `plan`; no requirement). `idea.register` is a form with no skill, where people write before AI: what they see, for whom, the evidence they have and how strong, each person's own input. `idea.frame`: AI turns it into a bet card (problem, who, evidence and its strength, the hypothesis in three parts, we believe / will result in / we will know when, the riskiest assumption, appetite, non-goals) and may ask questions. `bet.evidence`: AI proposes the cheapest test for the riskiest assumption and its materials; each person records what they observed and their own verdict (build, stop or reframe) as inputs only they see. `bet.decision`: AI consolidates only now (the evidence against the hypothesis, where the verdicts diverge, the decision the verdicts support), approved by product and engineering, 2 people. `change.spec`: a thin spec (primary metric, guardrails, rollback threshold, observation window, acceptance examples with MUST and MUST NOT, non-goals, irreversible effects, the experiment as text for now), 2 people. `change.plan`: a proportional plan naming the services it touches and risk flags, 1 engineer. `learning.read`: people record the measured result first, then AI writes the reading (confirmed, refuted or inconclusive against the frozen threshold, what changes, next bets citing this artifact's id), approved. `fix`: a short lane for bugs that still names a metric. Use only the components that exist (text, textarea, number); a verdict or a decision is a text field whose allowed values the skill and the label state. Stop is a recorded outcome of `bet.decision`; nothing blocks starting `change` after a stop today, so Status says so as a known limit. Write the skills explicit and unambiguous: the language rule (answer in the language of the people's input), exactly which fields to fill and how, what to do with earlier answers and comments on a revision, no cross-references to other skills, no quoted literals that invite doubt; stay compatible with `main` today and easy for spec 012 to adapt when it moves Studio's instruction text into the workspace. Update `docs/product/workspace.md` and Status where they describe the example flows. Proof: the full check, and one paid end-to-end run of `idea` then `bet` through a real `quatilo up` (form, AI round, hidden verdicts, decision approved by two accounts) within the check's paid ceiling."

## Clarifications

No questions for the maintainer: the input fixes the flows, steps, fields and rules that matter, and the maintainer reviewed the cycle's design before this spec. The choices this spec makes where the input is silent are under Assumptions; each is workspace configuration a company edits, not a Studio behavior.

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script.

The people are the **contributors** and **approvers** of docs/product/people.md, working through the Studio API or the Studio web app, and the **harness engineers** who start from the standard workspace. Everything this spec adds is workspace configuration that **Studio** loads and that the **Runner** reads during rounds; no component changes.

### User Story 1 - From an idea to a decision to build, stop or reframe (Priority: P1)

A product person registers an idea in a form, before any AI writes: what they see, for whom, the evidence they have and how strong it is. Once a product person approves the form, AI writes a bet card from what each person wrote, and may ask questions. With the card approved, someone starts `bet` on the same artifact: AI proposes the cheapest test of the riskiest assumption and its materials; a product person and an engineer each record what they observed and their own verdict, which the other cannot see while the version is open, and approve. Only then does AI consolidate the evidence against the hypothesis, where the verdicts diverge and the decision they support; both approve, and the decision is recorded.

**Why this priority**: The decision to build is the point the cycle exists for; it is the part that runs on a paid model in the check.

**Independent Test**: The end-to-end test through `quatilo up` with the example workspace, two accounts and the real Runner, asserting structure, visibility and facts, never model text.

**Acceptance Scenarios**:

1. **Given** the example workspace, **When** a person starts `bet` on a new artifact, **Then** Studio refuses it with `requirements-unmet`; `idea` starts on a new artifact, and `bet` starts where `idea` finished.
2. **Given** a new `idea` flow run, **When** an engineer fills the form and approves, **Then** `register` stays open, since the rule needs the product role.
3. **Given** the engineer approved `register`, **When** a product person fills the form and approves, **Then** a round writes `frame`'s first version with every bet card field filled.
4. **Given** `frame` open, **When** a product person fills any question AI added and approves, **Then** the `idea` flow run finishes and `bet` can start on its artifact.
5. **Given** `bet` started, **When** its first round ends, **Then** `evidence` is open with the riskiest assumption, the cheapest test and the materials filled, and two empty inputs: what the person observed and their verdict.
6. **Given** a product person saved both inputs of `evidence`, **When** an engineer reads the step, **Then** the engineer sees only their own empty inputs, never the product person's values.
7. **Given** both people filled their inputs and approved `evidence`, **When** the next round ends, **Then** `decision` is open with the evidence against the hypothesis, the divergence, the decision and its rationale filled.
8. **Given** `decision` open, **When** only the product person approves, **Then** the step stays open; **When** the engineer approves too, **Then** the step and the `bet` flow run finish.
9. **Given** the run ended, **When** the facts are read, **Then** the `idea` flow run has `flow-run.started`, then for each step `version.recorded`, the approvals and `step.finished`, then `flow-run.finished`, and so does the `bet` flow run, and the paid requests stay within the full check's ceiling.

---

### User Story 2 - From a decision to a thin spec, a plan and a learning (Priority: P2)

After a decision to build, someone starts `change`: AI writes a thin spec from the bet, which a product person and an engineer approve, then a proportional plan naming the services it touches and its risk flags, which an engineer approves. After the observation window, someone starts `learning`: people first record the measured result and their own reading, then request the reading, and AI writes it against the threshold the spec froze, with the next bets citing the artifact; a product person approves it.

**Why this priority**: These flows complete the cycle, but their rounds would add paid requests beyond the check's ceiling, so they are proven as files.

**Independent Test**: The example workspace test loads every flow against the catalog and checks the requirements chain, each step's fields with their component, read-only and required settings, its skills and its rule, and that every skill a flow names exists and names each read-only field it fills.

**Acceptance Scenarios**:

1. **Given** the example workspace, **When** its flows load, **Then** all five load with no refusal, `change` requires `bet`, `learning` requires `change` and `fix` requires nothing.
2. **Given** `change.spec`, **When** its fields are read, **Then** it declares the primary metric with the value that confirms the hypothesis, guardrails, rollback threshold, observation window, acceptance examples, non-goals, irreversible effects with the person or role who acts if each goes wrong, the experiment and what changes, all read-only and required, with a rule of 2 people with product and engineering.
3. **Given** `change.plan`, **When** its fields are read, **Then** it declares the approach, the services it touches and the risk flags, with a rule of 1 engineer.
4. **Given** `learning.read`, **When** it starts, **Then** it has no start skill, so its first version is the declared fields: inputs for the measured result and each person's reading, and empty read-only reading fields, which its revision skill fills when a person requests the reading.

---

### User Story 3 - A short lane for a bug (Priority: P2)

A person describes a bug in a form, with the metric that shows it; AI plans the fix with its likely cause, the metric and the value that shows the fix, how to roll it back, the services it touches and risk flags; an engineer approves. `fix` requires no other flow, so it starts on a new artifact.

**Why this priority**: Without a short lane, every small fix would go through the whole cycle.

**Independent Test**: The example workspace test, as for User Story 2.

**Acceptance Scenarios**:

1. **Given** the example workspace, **When** its flows load, **Then** `fix` has a form step `describe` with a required metric input, and a step `plan` with a start and a revision skill and a rule of 1 engineer.

---

### User Story 4 - Skills a model follows without stopping to guess (Priority: P1)

A harness engineer opens any skill of the standard workspace and finds, in the same order: the language rule, exactly where in the round's input to read, each field to fill and how, when to ask a question or that it adds none, what to do on a revision with earlier answers and comments, and the files to write. No skill names another skill.

**Why this priority**: Measured on staging, a model spent most of a round's reasoning on ambiguity the skills left; the cycle has more fields, so it would cost more.

**Independent Test**: The example workspace test checks that every skill's name matches its folder, that it has the outline's sections and names `fields.json`, that it names each read-only field its step declares, and that it names no other skill of the workspace.

**Acceptance Scenarios**:

1. **Given** any skill a flow names, **When** the test reads it, **Then** its front matter name is its folder's name, it has the sections Language, Source, Fields, Questions and Files, names `fields.json`, and names every read-only field its step declares.
2. **Given** any skill, **When** the test reads it, **Then** it names no other skill of the workspace.

### Edge Cases

- A person approves `register` alone without a product role: the step waits for a product person, who may add their own input before approving; the bet card reads every approval's snapshot, the ones that do not count included.
- `frame` asks no question: the product person approves directly.
- A verdict written in another language or with more words is read by its meaning; one that means none of build, stop or reframe counts as reframe, and the divergence says so.
- `register` holds no evidence: the bet card says that no evidence was given and that its strength is opinion, and never invents evidence.
- Verdicts tie, such as one build and one stop: the decision is reframe.
- `change` starts after a decision to stop or reframe: nothing blocks it today; the spec's first sentence says the recorded decision was not to build, and Status lists the limit.
- `learning.read`'s first version is approved before anyone requests the reading: the learning finishes with no reading; Status lists the limit.
- `learning.read` is asked for a reading with no measured result recorded: the outcome is inconclusive and the reading says no result was recorded.
- A revision request on `evidence` writes a new version with every input empty again, so each person records their observation and verdict again.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `examples/workspace/flows/` MUST hold exactly `idea`, `bet`, `change`, `learning` and `fix`, with the steps and requirements of the input, and the earlier `describe` and `shape` steps removed.
- **FR-002**: Every field MUST use `text`, `textarea` or `number`; the catalog keeps these three only.
- **FR-003**: `idea.register` MUST be a form with no skill whose inputs are what the person sees and for whom (required), and the evidence they have and its strength on a stated scale (optional), with a rule of 1 person with the product role.
- **FR-004**: `idea.frame` MUST declare, read-only and required, the problem, who has it, the evidence and its strength, the three parts of the hypothesis, the riskiest assumption, the appetite and the non-goals, with a start and a revision skill, a rule of 1 person with the product role, and a skill that may add at most two question inputs and, when nobody gave evidence, writes that none was given and that its strength is opinion.
- **FR-005**: `bet.evidence` MUST declare, read-only and required, the riskiest assumption, the cheapest test with the result that would support or refute it, and the materials, and, as required inputs, what the person observed and their verdict, a `text` whose label states build, stop or reframe; rule 2 people with product and engineering.
- **FR-006**: `bet.decision` MUST declare, read-only and required, the evidence against the hypothesis, where the verdicts agree and diverge, the decision as a `text` whose label states build, stop or reframe, and its rationale; rule 2 people with product and engineering. The counted verdicts are the `verdict` values in the snapshots of `evidence`'s approvals that count toward its rule; each is read by its meaning, and one that means none of the three counts as reframe. The decision MUST be the verdict every counted verdict shares, otherwise the one most give, and reframe on a tie or with no counted verdict. A person with a counted verdict who says in a comment on `decision` that they now hold another verdict replaces theirs on the next version.
- **FR-007**: `change.spec` and `change.plan` MUST declare the fields of User Story 2, read-only and required, with rules of 2 people with product and engineering, and 1 engineer; the irreversible effects field names, for each effect, the person or role who acts if it goes wrong, or says there is none.
- **FR-008**: `learning.read` MUST have only a revision skill, optional inputs for the measured result and each person's own reading, optional read-only fields for the outcome (a `text` whose label states confirmed, refuted or inconclusive), the reading, what changes and the next bets, and a rule of 1 person with the product role.
- **FR-009**: `fix.describe` MUST be a form with required inputs for what happens, where and how to reproduce it, and the metric that shows it; `fix.plan` MUST declare, read-only and required, the likely cause, the fix, the metric with the value that shows the fix, the rollback, the services and the risk flags, with a rule of 1 engineer.
- **FR-010**: Every skill MUST state: the language rule, the exact parts of the round's input it reads, each field it fills and how, whether it adds questions, what it does on a revision with earlier inputs, answers and comments, and that it writes only `fields.json`. A skill MUST NOT name another skill, and MUST NOT quote a fixed sentence for a value.
- **FR-011**: The skills MUST work with the instructions Studio sends on `main` today, which describe the request and `fields.json`, and MUST NOT depend on a workspace `AGENTS.md`.
- **FR-012**: The example workspace test MUST check FR-001's flows and requirements; for every step, each field's name, component, read-only and required settings, its start and revision skills, and its rule's minimum and roles, as FR-003 to FR-009 state; and that every skill exists with its folder's name, has the sections Language, Source, Fields, Questions and Files, names `fields.json`, names each read-only field its step declares, and names no other skill.
- **FR-013**: Studio's end-to-end test MUST run `idea` then `bet` through `quatilo up` with two accounts, a product person and an engineer, prove that `bet` is refused on a new artifact, that the engineer's approval of `register` alone leaves it open, that an input is hidden from the other person while the version is open, and that one approval of `decision` leaves it open, and stay within the full check's paid ceiling.
- **FR-014**: `docs/product/workspace.md`, `examples/workspace/README.md`, `apps/studio/AGENTS.md`, `docs/status/build.md` and the paid request count in `docs/contributing/how-we-work.md` MUST describe the new example flows, and Status MUST list as known limits that nothing blocks `change` after a stop, that `learning.read` can finish before its reading, and that the rounds of `change`, `learning` and `fix` and every revision skill run in no test.
- **FR-015**: The values of `bet.decision`'s `decision` and `learning.read`'s `outcome` MUST be exactly one of the words their label lists, as the label writes them, whatever language people write in; every other value follows the language rule.

### Key Entities

- **Flow file** (unchanged format): id, name, version, requires, steps with fields, skills and rule, as Studio loads it today.
- **Skill** (unchanged format): an OpenCode `SKILL.md` with front matter name and description, read by the Runner's session.

## Out of Scope *(mandatory)*

- Any change to Studio, the Runner, the CLI, the Studio web app or the Orchestrator, including blocking `change` after a stop, a choice component, a conditional listener, a link between artifacts and a workspace `AGENTS.md` that replaces Studio's instructions (spec 012).
- Running the rounds of `change`, `learning` and `fix` on a paid model in the check, and raising the paid ceiling.
- Judging the quality of the text a model writes.
- New catalog components, services, listeners or executions in the example workspace.

## Deployment Context *(mandatory)*

The example workspace is what `quatilo up --workspace examples/workspace` loads on a company's machine and what staging loads from `main`; rounds run on the model of `studio.yaml` through OpenRouter. No new endpoint, port or setting.

## Critical Invariants *(mandatory)*

- Every flow in the example workspace loads; a refused flow would be invisible in the app.
- Every step finishes with a person's approval; AI never decides the verdicts, which only people write.
- No AI field states a decision before the people's verdicts exist: `bet.evidence` has no decision field, and `bet.decision` starts only after `evidence` finished.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The example workspace test passes with the five flows, the requirements chain and the skill checks.
- **SC-002**: The end-to-end test runs `idea` then `bet` through `quatilo up` with two accounts and passes.
- **SC-003**: The full `bun run check` passes with the paid requests at or under 60, the count it prints recorded in the pull request.
- **SC-004**: The changed docs pages build and are reviewed in screenshots from the disposable browsers.

## Assumptions

- `idea.register` and `idea.frame` require the product role, one person, as the research recommends for the first stage; anyone may still fill the form, and their input counts in the bet card.
- `learning.read` requires the product role, one person.
- `fix.describe` requires one person of any role.
- The evidence strength scale is opinion, existing data, user conversations, test, experiment.
- A tie between verdicts gives reframe, since neither build nor stop has the support of the people who decide.
- The thin spec adds what changes for people, so the spec says what it builds, and its primary metric carries the value that confirms the hypothesis, which `learning.read` reads as the frozen threshold together with the rollback threshold of the guardrails.
- Rounds write only `fields.json`, no Markdown file: every value lives in a field people comment on, and each extra file cost turns in the staging measurement.
- The end-to-end test runs three rounds, no revision, to stay within the paid ceiling; the revision skills are checked as files.
