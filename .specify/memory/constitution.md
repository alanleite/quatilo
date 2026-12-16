<!--
Sync Impact Report
Version: 2.4.0 -> 3.0.0 (MAJOR: Principle VI is redefined; sessions no longer receive only the
network they declared, their network is open on purpose)
Modified: VI. Isolated, Least-Access Agent Sessions (title kept): network removed from what a
session declares; isolation stated as the read-only filesystem, credentials only as files and no
Studio or Git credential in the session; egress restriction left to the company's infrastructure
Added sections: none. Removed sections: none.
Templates and docs: .specify/templates/plan-template.md lists the principle by its unchanged title,
no change. docs/product/guarantees.md, docs/product/components.md, docs/architecture/runner.md,
docs/architecture/decisions.md and docs/status/build.md already describe the open network (#27)
Deferred: none
-->
# Quatilo Constitution

## Core Principles

### I. Platform, Not Methodology

Scope: product behavior.

Quatilo provides building blocks and guarantees; each company designs its own process.

- Features MUST NOT hard-code a company process, a fixed sequence of steps or a single
  example journey. Flow-specific behavior MUST be configuration, not code paths.
- A concrete example used to design a capability MUST NOT become the only way the capability
  works.
- Configuration MUST NOT be able to switch off a guarantee in this constitution.

Rationale: the product exists so companies shape their own flows (docs/product/why.md). A previous
attempt fixed its first journey in code and lost that flexibility.

### II. AI Builds, People Decide

Scope: product behavior.

AI does the building; people decide together at the points that matter, and the harness judges
what AI builds by its impact.

- Only the platform writes artifacts. AI writes their versions through the platform; people fill
  their inputs, comment and react, also only through the platform. No person or integration edits
  an artifact outside the platform.
- Every change to an artifact is recorded and never changed: AI's changes as new versions, each
  person's inputs with their reaction. A version MUST NOT change.
- Every flow step MUST finish with a person's approval: each company configures, per step, how
  many people and which roles its approval needs, never whether it needs one. An approval MUST
  come from a person and be tied to the exact version approved; a new version needs new
  approvals. The steps of an execution are not flow steps: they finish by their outcome, with no
  person in the middle, because people approved the plan the execution implements.
- Nobody reviews generated code. Quatilo MUST NOT require a person to review the code AI
  generates before it merges or launches, except for a critical change: one whose repository
  requires review. The Orchestrator waits without a deadline for the required reviews, then
  merges when the repository's other conditions are met. The harness judges the change by its
  impact: it isolates the change, validates it, takes it to production behind guardrails,
  measures it and rolls it back.
- When generated code is wrong, or AI could not build it, engineers fix the harness (skills,
  flows, executions, tests, metrics), never the generated code.
- Agents MUST NOT approve anything.
- Finishing a step MUST be verified by the server, never inferred from a button, a client or text
  produced by AI. A finished step MUST NOT change.

Rationale: autonomy in building is the goal; trust comes from people owning decisions on a
known version and from judging changes by their impact, not by reading code that the harness
can produce again (docs/product/why.md, docs/product/guarantees.md).

### III. Only Approved Work Runs

Scope: product behavior.

- A plan MUST be approved by a person before the Orchestrator executes it. No configuration
  removes this approval.
- The Orchestrator MUST execute a plan only in its latest approved version, verified at the
  moment work is dispatched. A missing, stale or mismatched approval MUST block execution.
- Because a finished step never changes, a plan's approval always rests on the approved spec
  version it read.
- Every decision and every action MUST leave a record: who decided what, on which version,
  what ran as a result and what it produced.
- Records MUST be sufficient to reconstruct why a change reached production, or why it did not.

Rationale: execution without a verifiable link to an approval breaks the core promise of the
platform.

### IV. Deterministic Validation; Unknown Is Not Success

Scope: product behavior and Quatilo development, as specified below.

- **Product:** Every spec in a company's flow MUST carry deterministic metrics that judge the
  change and drive its launch and rollback.
- **Product:** Done, launch and rollback decisions MUST come from checks and metrics, not opinion.
- **Product:** A missing, unknown, late or invalid signal MUST NOT count as success. The change
  holds and a person is called. Operations with an unknown outcome MUST NOT be retried blindly.
- **Development:** Each spec for Quatilo MUST define acceptance criteria verifiable by a
  deterministic test or script. Production metrics are not required in Quatilo's own specs.
- **Development:** Tests MUST exercise real behavior, including failure paths: stale approvals,
  missing signals, lost responses and interrupted runs. A test that cannot fail is not evidence.
- **Development:** A passing check proves only what it tested, not the whole spec.

Rationale: deterministic validation is what makes autonomy safe; a past test passed while
asserting nothing.

### V. Safe Effects in Production

Scope: product behavior.

- Changes MUST launch behind guardrails and follow a lifecycle that can advance, pause and roll
  back.
- Effects that cannot be rolled back (data migrations, messages sent, payments and similar)
  MUST be declared before launch, with the person who acts if something goes wrong.
- When an external tool executes a rollout or rollback, Quatilo MUST still decide whether to
  proceed and MUST verify the observed result.

Rationale: rollback does not undo every effect, and delegating a mechanism does not delegate
the decision.

### VI. Isolated, Least-Access Agent Sessions

Scope: product behavior.

- Every agent session MUST run isolated and receive only the access and credentials it
  declared.
- A session's network is open on purpose: it reaches the internet and the local network,
  including the remote MCP servers its workspace configures. Its isolation MUST come from a
  read-only root filesystem and workspace, AI provider credentials only as mounted files, and no
  Studio or Git credential in the session. A company that restricts egress does so in its own
  infrastructure; Quatilo MUST NOT claim network confinement it does not enforce.
- Isolation and confinement claims MUST be backed by evidence of the effective access, not
  inferred from the use of a container or a tool.
- Sessions MUST be tracked from admission to result, so no work is lost and no result is
  published twice.
- The Runner returns results and evidence; it MUST NOT judge quality or approve anything.

Rationale: agents act on real systems; a container alone was once mistaken for confinement.

### VII. Open, Vendor-Neutral and API-First

Scope: product behavior and Quatilo development: the platform's boundaries and APIs must
preserve vendor neutrality, and development must state actual dependencies, licenses and costs.

- Quatilo is open source. Product boundaries MUST NOT require a specific AI vendor, model or
  hosted service.
- Real dependencies, licenses and costs MUST be stated explicitly; "vendor-neutral" is claimed
  only for integrations that were actually proven.
- Everything Studio does MUST be available through APIs, and every client uses the same API,
  the Studio web app Quatilo ships as its reference client included. The web app and the UI
  components are optional; each company may start from them or build its own app.

Rationale: companies adopt Quatilo on their own infrastructure and with their own vendors
(docs/product/non-goals.md).

### VIII. Evidence Over Claims

Scope: Quatilo development and claims about product behavior.

- No work is reported done without proof proportional to its risk: what ran, what was observed
  and what remains unverified.
- Manual, simulated and integrated parts MUST be labeled as such. A manual or synthetic path
  shows that an experience works, not that it is automated.
- Agent output, a hash, a check, a production observation and a customer outcome prove
  different things; none substitutes for the others.

Rationale: honest evidence keeps decisions grounded and prevents false confidence.

### IX. Simplicity and Small Steps

Scope: Quatilo development.

- Build the smallest change that proves value, then grow. YAGNI applies.
- Every delivery MUST be independently demonstrable.
- Added complexity (new component, new cross-cutting dependency, new abstraction) MUST be
  justified in the plan. A structure already recorded as a decision, such as the ports, adapters
  and fakes of the code structure, is not added complexity and needs no justification per plan.

Rationale: small, verified steps are cheaper to review, to prove and to undo.

## Product and Technology Constraints

- The components are Studio, Orchestrator and Runner, with the responsibilities in
  docs/product/components.md. Every spec and plan MUST name which component owns each behavior. A
  component MUST NOT take over another component's responsibility.
- Specs and docs MUST use each term with the meaning it is defined with. User-facing terms are
  defined in docs/product/concepts.md and implementation terms on the relevant page in
  docs/architecture/; a new term is defined there first.
- Documentation is written in English only, in the docs/ site.
- Cross-cutting technology choices (language and runtime, repository layout, code structure,
  database, communication between components, how the Runner executes agents, deployment) MUST be
  recorded as decisions in the docs site before the first plan that depends on them. Feature
  plans MUST NOT introduce a new cross-cutting technology without such a decision. The
  amendment to docs/architecture/decisions.md that a plan needs MAY enter in the same pull request as the
  feature, once the maintainer approves the plan.
- Quatilo is licensed under Apache-2.0. Dependencies MUST use licenses compatible with it.
- Secrets MUST NOT be committed. Credentials stay with the company that owns them.

## Development Workflow and Quality Gates

- Work follows the Spec Kit flow: /speckit.specify → /speckit.clarify → /speckit.plan →
  /speckit.tasks → /speckit.analyze → /speckit.implement → /speckit.converge.
- Quatilo's development specs describe what and why from the point of view of the roles in
  docs/product/people.md. They MUST NOT choose technologies, and MUST include acceptance criteria
  verifiable by a deterministic test or script; production metrics are not required.
- Technology enters at /speckit.plan. A spec MAY name a technology already recorded as decided
  in docs/architecture/decisions.md when the feature is about that technology or depends on it; it MUST NOT
  choose a new technology or compare alternatives. Every plan MUST pass the Constitution Check;
  any violation MUST be justified in Complexity Tracking or the plan is rejected.
- Before merge: the required GitHub Actions check passes on the pull request's head commit,
  tests cover the failure paths named in Principle IV, and the evidence required by Principle
  VIII is attached. The check runs the synthetic and the complete integration suites; locally,
  contributors run the fast checks and the focused integration tests of what they changed.
- Every change MUST update the docs it leaves outdated, even when its spec does not name them.
- Changes to the docs site MUST pass bun run docs:check, and every affected page is reviewed
  visually before the change is reported.
- Merges to main require a maintainer's approval. Force pushes to main are not allowed.

## Governance

- This constitution supersedes other practices in this repository. The product pages Why,
  Guarantees and Non-goals in docs/product/ are its source; a change to one that affects a principle
  MUST be reflected in the other in the same change.
- Amendments are proposed as a change to this file with a Sync Impact Report and are approved
  by a maintainer.
- Versioning follows semantic versioning: MAJOR for removing or redefining a principle, MINOR
  for adding a principle or section or materially expanding guidance, PATCH for clarifications
  and wording.
- Compliance is checked in every plan (Constitution Check) and in every review. Exceptions are
  recorded in the plan with their justification and the condition that ends them. A
  violation still found after the one extra model review round is recorded as an exception
  pending the maintainer's decision and listed in the pull request; it starts no new round.
- Runtime guidance for documentation lives in docs/contributing/writing-docs.md.

**Version**: 3.0.0 | **Ratified**: 2026-12-03 | **Last Amended**: 2026-12-16
