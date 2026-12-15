# Feature Specification: The workspace's default and fallback model

**Feature Directory**: `specs/018-workspace-models`

**Created**: 2026-12-08

**Status**: Implemented

**Input**: User description (translated from Portuguese and condensed): "Spec 018 of Quatilo: the workspace's default and fallback model. The maintainer decided (2026-12-08): it already makes sense to implement the provider fallback, configured in the workspace, so every Runner sees the global fallback. Not only a fallback: a default model with its default thinking, and a fallback model with the fallback's thinking; a step of a workflow names one only when it wants to change it. Trigger: the OpenCode Go subscription hit its 5-hour limit (HTTP 429) and every AI round stopped; the Runner supports OpenCode Go and OpenRouter by API key. Design: the workspace declares, in one place every component reads (Studio, Orchestrator, Runners), the default model with its thinking (the model's reasoning effort, OpenCode's variant) and the fallback model with its thinking; a step of a flow, and later of an execution, names a model or thinking only when it wants something different. When the model a session should use does not work because of the provider (rate or usage limit, unavailable, credential refused; say exactly which signals count, from what OpenCode and the providers return), the session runs on the fallback; a bad or invalid answer from the model is not a reason to fall back, that stays with the round's attempts. What ran is recorded and visible: the facts and the result say which model and thinking actually ran and that it was the fallback, the dashboard and the Studio app show it. Decide and justify where the configuration lives, whether the Runner switches within the same attempt or the next attempt uses the fallback (prefer what loses the least work and keeps 'at most N attempts' true), what happens when the fallback fails too, validation at load, and how the thinking maps to OpenCode for each provider. No return policy beyond 'each session starts with its primary model'."

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script. Quatilo development specs do not require production metrics.

The roles are those of [People](../../docs/product/people.md): the harness engineer who writes the workspace, the people who take part in a flow, and the engineer who builds Quatilo and reads its dashboard.

### User Story 1 - One place for the default and the fallback model (Priority: P1)

A harness engineer writes, once in the workspace, the model every AI session uses by default with its thinking, and the model it falls back to with its thinking. Studio's rounds use them when their step names none, and a step that wants a different model or thinking names only what it changes. A mistake in the file, such as a model that is not `provider/model` or a provider the workspace's OpenCode configuration does not declare, is refused when Studio reads it, with a problem that names the file and the field.

**Why this priority**: without one place, the default lives in Studio's own options and the fallback nowhere; every other story reads this file.

**Independent Test**: with fakes, a round of a step that names nothing is requested with the workspace's default model, thinking and fallback; a step that names only a thinking keeps the default model; a step that names only a model runs with no thinking of its own; an invalid file fails the round with problems that name it.

**Acceptance Scenarios**:

1. **Given** a workspace whose models file names a default model with thinking `high` and a fallback model with thinking `low`, **When** a round starts on a step that names no model, **Then** its request names the default model with `high` and the fallback model with `low`.
2. **Given** a step that names only the thinking `max`, **When** its round starts, **Then** its request names the default model with `max`, and the same fallback.
3. **Given** a step that names only another model, **When** its round starts, **Then** its request names that model with no thinking, and the same fallback.
4. **Given** a models file whose default model has no `/`, or whose fallback's provider the workspace's OpenCode configuration does not declare, or with an unknown key, **When** a round starts, **Then** the round fails with problems naming `models.yaml` and the field, and no work item is enqueued.
5. **Given** a workspace with no models file, **When** a round starts, **Then** the round fails with the problem that `models.yaml` cannot be read.

---

### User Story 2 - A session the provider refuses runs on the fallback (Priority: P1)

When the AI provider refuses or fails the model a session runs on, for a reason that is the provider's and not the answer's, the Runner moves the session to the fallback model and thinking and lets it continue in the same attempt, from where it stopped, so the work already done is kept and the attempt still counts once. A model that answers badly, or an answer Studio refuses, never moves a session to the fallback: those stay with the round's attempts.

**Why this priority**: this is the incident that triggered the spec: a usage limit stopped every round, and a second provider was available.

**Independent Test**: with the AgentSession fake, a main session that fails or waits for each provider signal ends `succeeded` on the fallback with one attempt; a session that fails for any other reason ends `session-error` with no switch.

**Acceptance Scenarios**:

1. **Given** a request with a fallback, **When** the main session fails because the provider refused the credential, **Then** the Runner switches the session to the fallback model and thinking, asks it once to continue, the session finishes, and the result is `succeeded` with the fallback as what ran and the reason `credential-refused`.
2. **Given** the same request, **When** the main session fails because the provider's usage limit or credits ran out, or because the provider kept answering with a rate limit, a server error or a broken connection until OpenCode gave up, **Then** it runs on the fallback in the same attempt, with the reason `usage-limit`, `rate-limit` or `provider-unavailable`.
3. **Given** the same request, **When** OpenCode is waiting to retry the main session's model call because the provider asked it to wait at least 30 seconds after a rate limit, a server error or a broken connection, **Then** the Runner does not wait: it stops that call and moves the session to the fallback.
4. **Given** the same request, **When** the main session fails because the provider refused the request itself (a bad request, an unknown model), because the model's answer could not be read, because OpenCode has no route to the model, or for any error that is not the provider's, **Then** the run ends `failed` with `session-error`, as before, and no switch happens.
5. **Given** a request whose primary and fallback are the same model and thinking, **When** the provider refuses the primary, **Then** no switch happens and the run ends as in User Story 3.

---

### User Story 3 - When the fallback fails too (Priority: P2)

When the fallback also fails for a provider reason, or a request has no fallback, the Runner stops the session at once instead of letting it wait for the provider until the timeout, and the run ends `failed` with a diagnostic that says the provider failed. The work item goes back to the queue as for any failure, and its next attempt starts again on the primary model.

**Why this priority**: without it, a session waits up to its timeout on a provider that asked for minutes or hours, and the failure looks like any session error.

**Independent Test**: with fakes, a session that falls back and then meets a provider signal on the fallback ends `failed` with `provider-failed`; a request without a fallback ends the same way on the first signal; the next attempt's session is created on the primary.

**Acceptance Scenarios**:

1. **Given** a session already on the fallback, **When** the fallback's provider fails for one of the signals of User Story 2, **Then** the Runner stops the run, the result is `failed` with `provider-failed`, and it names the fallback as what ran with the reason of the first switch.
2. **Given** a request without a fallback, **When** the provider fails the primary for one of those signals, **Then** the result is `failed` with `provider-failed` and what ran names the primary with no fallback.
3. **Given** a work item whose attempt ended `provider-failed`, **When** the queue gives it to a new attempt, **Then** that attempt's session is created on the primary model and thinking.

---

### User Story 4 - What ran is recorded and visible (Priority: P2)

Every result says which model and thinking the main session ran on at the end and, when it fell back, why. The moment of the switch is a fact of its own, with the model it left, the model it took and the provider's error. Studio keeps what ran with each version it records, its API answers it for every version, and the Studio web app shows it on the step; the developer dashboard shows each run's model and marks the runs that fell back.

**Why this priority**: people and the harness engineer must see that a version was written by the fallback, and why, to trust it and to fix the harness or the subscription.

**Independent Test**: from a run that fell back, the result's `ran`, the switch fact, the version Studio recorded, the step's API answer, the web app's rendering from a recorded answer and the dashboard's board all name the fallback and the reason.

**Acceptance Scenarios**:

1. **Given** a run that fell back, **When** it ends, **Then** its result names the fallback model and thinking with the reason, and one switch fact was recorded before it with the primary, the fallback, the reason and the provider's error type, status and message.
2. **Given** a run that never created its main session, such as one whose image is missing, **When** it ends, **Then** its result says nothing ran.
3. **Given** a version Studio recorded from a run that fell back, **When** a person reads the step, **Then** the API answers, for that version, the model and thinking that ran and the reason, and the web app shows them on the version, saying it was the fallback.
4. **Given** runs on the primary and on the fallback in the development database, **When** an engineer opens the dashboard, **Then** each run shows the model that ran, and a run that fell back is marked with its reason.

### Edge Cases

- A provider signal arrives while the Runner is reading whether the switch message arrived: the switch message carries an id the Runner chose, so a second send never adds a second message; when its arrival can be neither proven nor ruled out, the run is lost, as for the instructions.
- The switch request itself fails (OpenCode does not accept the model): the run ends `failed` with `provider-failed`, since the session cannot continue on either model.
- A cancel or the timeout arrives during the switch: the run stops as on any cancel or timeout; no switch message is sent after either.
- The session still shows the primary's failure, or the end of the Runner's own interrupt, until the fallback's first call: only what the session records after the resume message counts as a signal, and the interrupt the Runner asked for is never an error.
- A child session's model fails because of its provider: subagents keep their own models from the workspace and are not switched; the main session's skill decides what to do with the child's failure, as today.
- The provider fails after the session has written some files: the session continues on the fallback with what it wrote and its whole conversation, since it is the same session.
- A short rate limit that the provider asks to retry in a few seconds: OpenCode's own retries run first; the Runner switches only when OpenCode gives up or the provider asks to wait 30 seconds or more.
- A thinking the model does not offer: OpenCode has no route to it and the session fails at once with `session-error`; it is a mistake in the workspace, not the provider's, so it does not fall back.

## Requirements *(mandatory)*

### Functional Requirements

#### The models file (Studio and every requester)

- **FR-001**: The workspace MUST hold one models file, `models.yaml`, with `version: 1`, a `default` and a `fallback`, each a `model` named `provider/model`, the provider of lowercase letters, digits and dashes, and an optional `thinking`; any other key is refused.
- **FR-002**: A thinking MUST be a short name of lowercase letters, digits and dashes, at most 32 characters, passed to OpenCode as the model's variant; which names each model offers is OpenCode's, per provider and model.
- **FR-003**: Reading the models file MUST refuse a model whose provider the workspace's OpenCode configuration, `opencode.json`, does not declare under `provider`, and MUST name the file and the field in each problem.
- **FR-004**: One shared rule MUST decide a session's models from the models file and a step: a step that names neither a model nor a thinking gets the default with its thinking; one that names only a thinking gets the default model with that thinking; one that names a model gets that model with the step's thinking or none; the fallback is always the models file's fallback with its thinking.
- **FR-005**: Studio MUST read the models file each time it starts a round and fail the round with the file's problems, enqueuing nothing, when the file is missing or invalid, or when a step names a model whose provider is not declared.
- **FR-006**: Studio's own options MUST no longer hold a model: they keep the context limit and timeout of rounds whose step names none.
- **FR-007**: A flow step MAY name `session.thinking` next to `session.model`, `session.contextLimit` and `session.timeoutSeconds`.

#### The request and the Runner

- **FR-008**: A step request MUST be able to carry the main session's thinking and a fallback, a model with an optional thinking; both are optional, so a request without them runs as before.
- **FR-009**: The Runner MUST create the main session on the request's model and thinking, set the request's context limit on the primary and on the fallback model, and never read the models file.
- **FR-010**: The Runner MUST treat as a provider signal, on the main session, exactly the OpenCode errors that say the provider refused the credential (`provider.auth`), ran out of quota or usage (`provider.quota`), rate-limited the call (`provider.rate-limit`), failed on its side (`provider.internal`) or broke the connection (`provider.transport`); it MUST count them when the main session failed with one of them, or while OpenCode waits to retry a call that failed with one of the last three and the provider asked to wait at least 30 seconds. Every other error, `provider.invalid-request`, `provider.invalid-output` and `provider.no-route` included, MUST NOT be a provider signal.
- **FR-011**: On a provider signal while the main session runs on its primary and the request names a fallback that differs from the primary, the Runner MUST, within the same attempt: stop the waiting call when the session is still running, switch the main session to the fallback model and thinking, and send once a fixed message asking the session to continue, with an id it chooses, keeping the rule that the Runner never sends a message twice without proof that it did not arrive.
- **FR-012**: A run MUST switch at most once, from the primary to the fallback; every new session, every new attempt included, starts on its request's primary.
- **FR-013**: On a provider signal when the run already switched, when the request has no fallback, when the fallback equals the primary, or when OpenCode refuses the interrupt, the switch or the resume message, the Runner MUST stop every session of the run and end it `failed` with the new diagnostic `provider-failed`, which goes back to the queue like every failure but `request-invalid`.
- **FR-014**: Every result MUST carry `ran`: the model and thinking the main session ran on at the end and the fallback reason, `credential-refused`, `usage-limit`, `rate-limit` or `provider-unavailable`, or none when it did not fall back; `ran` is empty when no main session was created.
- **FR-015**: The Runner MUST record a fact at the moment of a switch, `run.model-fallback`, with the model and thinking it left, those it took, the reason, and the provider error's OpenCode type, HTTP status when given, and message, cut to 300 characters, with every run of 24 or more letters, digits and the characters `_-./+=`, which could be part of a key, replaced by `…`.

#### What ran, in Studio and the dashboard

- **FR-016**: Studio MUST keep with each version it records from a result what ran, and its API MUST answer it for the current version and for every version of the step's history, `null` for a version no round wrote.
- **FR-017**: The Studio web app MUST show on a version written by a round the model and thinking that ran and, when it fell back, that it was the fallback and why.
- **FR-018**: The developer dashboard MUST show for each run the model that ran when its result says it, and mark a run that fell back with the reason, from its result or, while it runs or when it ended with no result, from its `run.model-fallback` fact.

#### Requesters to come

- **FR-019**: The shared rule of FR-004 and the models file's validation MUST live where every component imports them. Before each session step the Orchestrator MUST read and validate the workspace models and providers, resolve the step's optional overrides with that rule and enqueue the resolved primary and fallback; an invalid file or undeclared provider ends the execution as a setup failure without enqueuing the step.

### Key Entities

- **Models file**: the workspace's default model and thinking and its fallback model and thinking, read by every requester.
- **Session models**: what one request carries: the primary model and thinking, and the fallback.
- **Provider signal**: an OpenCode error on the main session that says the provider, not the answer, failed; one of four fallback reasons.
- **What ran**: the model and thinking the main session ended on, and the fallback reason or none.
- **Switch fact**: `run.model-fallback`, the moment a run left its primary.

## Out of Scope *(mandatory)*

- Switching child sessions (subagents) to a fallback; their models stay the workspace agents' own.
- A fallback per step or per execution; the fallback is the workspace's.
- More than one fallback, or a chain of fallbacks.
- Returning to the primary within a session; only a new session starts on the primary.
- Checking, before a session starts, that OpenCode offers the model and the thinking.
- Choosing a model by cost, speed or the provider's reported usage limits.
- Showing what ran for an attempt that did not produce a version in the Studio web app.

## Deployment Context *(mandatory)*

- Runs on the company's machines: Studio and Runners read the same workspace folder; Runners reach the AI providers over the internet with the API keys of their local credentials folder.
- Only the company's people reach Studio's API and the web app; the dashboard is a developer tool on the development database.
- Providers are OpenCode Go and OpenRouter by API key; the pinned OpenCode image decides how each provider's errors are classified.

## Critical Invariants *(mandatory)*

- **CI-001**: An error that is not a provider signal never moves a session to the fallback (FR-010).
- **CI-002**: A run switches at most once, within its attempt, and a new attempt starts on the primary (FR-011, FR-012).
- **CI-003**: The switch message is never added twice to a session (FR-011).
- **CI-004**: A result that fell back says so: `ran` names the fallback and its reason (FR-014).

## Success Criteria *(mandatory)*

- **SC-001**: For each of the five provider error types, a fast test shows the session ends `succeeded` on the fallback in one attempt, with the matching reason in `ran` and one switch fact.
- **SC-002**: A fast test shows that `provider.invalid-request`, `provider.invalid-output`, `provider.no-route`, a tool error and an unclassified error end `session-error` with no switch.
- **SC-003**: Fast tests show `provider-failed` when the fallback fails too, when there is no fallback, when the fallback equals the primary and when the switch is refused, and that the next attempt's session is created on the primary.
- **SC-004**: A fast test shows a retry the provider asked to wait 30 seconds or more for switches, and one under 30 seconds does not.
- **SC-005**: Fast tests show Studio's request for each combination of FR-004, and a round failed with problems for a missing models file, an invalid one and an undeclared provider.
- **SC-006**: One paid end-to-end run, through the real Runner and OpenCode, starts on a provider that refuses its credential and finishes `succeeded` on OpenRouter as the fallback, with `ran` and the switch fact saying so, within the shared paid ledger's ceiling.
- **SC-007**: The integration contract of AgentSession proves on the pinned image, with no paid call, that a refused credential reads as `provider.auth` and that the switch is accepted.
- **SC-008**: Studio's API answer and the web app's rendering from a recorded answer show what ran for a version written by the fallback; the dashboard's board marks such a run.

## Assumptions

- The requester resolves the session's models and puts them in the request; the Runner runs what the request says, as it does for every other setting, so the work item records exactly what was asked. Every Runner gets the same fallback because every requester reads the same file.
- The switch happens within the attempt: it keeps the session's conversation and files, costs no attempt, and needs no new container.
- The fallback is required in the models file: a company with one provider names another model of it, or the same model, in which case nothing switches.
- OpenCode's own retries handle a short rate limit or server error first; the 30-second threshold is fixed, not configurable.
- A workspace written before this spec, with a model in Studio's options and no models file, fails its rounds with a problem that names the missing file until the file is added; there is no migration, since the schema and the workspace formats may change until the first release.
- The example workspace keeps OpenRouter's model as its default, so the paid tests keep their model, with thinking `low`, and falls back to the same model through OpenCode Go.
