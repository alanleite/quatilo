# Implementation Plan: A flow requires other flows

**Git Branch**: `009-flow-requires` | **Feature Directory**: `specs/009-flow-requires` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/009-flow-requires/spec.md`

## Summary

A flow file gains an optional `requires`, a list of flow ids, and a flow runs at most once on an artifact (the maintainer's answer). Studio's pure domain checks it when it loads the flows (unknown ids, cycles, requirements on refused flows) and when a flow run starts (every required flow has a finished flow run on the artifact; never on a new artifact), in the transaction that already holds the artifact's row. One pure function decides whether a flow can start on an artifact, and both the start and the artifact's read use it (research R2). The API gives each flow's `requires`, each artifact's flows with whether they finished, and on one artifact the startable flows with the reason for the others. The web app offers only flows without requirements on a new artifact and, on an artifact, only what the artifact says can start, naming the flows that must finish first. The example workspace's `change` requires `idea`.

- **Studio domain** (`apps/studio/src/domain/`): `flow.ts` parses `requires` and resolves it across the folder in `loadFlows`; a new `requires.ts` holds `startRefusal` (why a flow cannot start on an artifact, or null) and the artifact's flows; `decisions.ts` calls `startRefusal` in `startFlowRun`; `view.ts` adds `flows` to every artifact and `startable` to one; `errors.ts` and `api.ts` add `requirements-unmet` and `flow-already-ran` (409).
- **Studio use cases** (`apps/studio/src/app/operations.ts`): `readArtifact` reads the flows and adds `startable`.
- **Studio adapter** (`postgres-studio-store.ts`): a flow copy stored before `requires` existed reads as `requires: []`.
- **Web app**: `domain/api.ts` types, `domain/artifacts.ts` start options and finished-flow tags, the `Artifacts` and `Artifact` screens, the fake `StudioApi` and the contract suite's workspace.
- **Example workspace**: `change.yaml` requires `idea`.
- **Docs**: Studio architecture page, Workspace and Concepts, Build status, spec 007's API and workspace contracts updated in place.

## Technical Context

**Language/Version**: TypeScript and Bun 1.4.5 (see `docs/architecture/decisions.md`)

**Primary Dependencies**: none new; `zod` already validates flows.

**Storage**: PostgreSQL, unchanged schema: the flow copy in `quatilo.flow_runs.flow` (jsonb) holds `requires` like any other key of the flow; the requirement is read from the flow file at start, never from a copy.

**Testing**:

- Fast tests: `test/domain/catalog-flow.test.ts` for loading (unknown id, self, two- and three-flow cycles, repeated id, refused required flow, valid chain); `test/domain/requires.test.ts` for `startRefusal` and the artifact's flows; `test/app/requires.test.ts` through the API handler on the fakes: start refused on a new artifact, without the required flow, with it going, and allowed once finished, and a second start of the same flow refused, with nothing recorded on refusal; tests that started a flow twice on one artifact (`test/app/idea-flow.test.ts`, `test/integration/concurrency.test.ts`) start a second flow instead; `startable` read before each start matches the start's answer; `test/domain/api.test.ts` for the status of `requirements-unmet`; `test/example-workspace.test.ts` checks `change` requires `idea`.
- Web app: `test/domain/artifacts.test.ts` for start options on a new artifact and on one; `test/integration/page.test.tsx` renders both screens from recorded responses; the `StudioApi` contract suite gains a flow with a requirement and the test "an artifact says which flows can start, and starting agrees", run on the fake and on a real Studio on the development database (SC-003).
- Browser evidence outside `bun run check`: the app walked in the disposable browsers against a real Studio with the contract suite's workspace (no model call), captured at 1440 and 390 px (SC-005). That workspace has a third flow without requirements, since in a workspace of only `idea` and `change` every artifact starts with `idea`, so `requirements-unmet` on an existing artifact cannot be shown.

**Critical invariants**:

- CI-001 (never on a new artifact): `test/app/requires.test.ts` "a flow with requirements never starts on a new artifact"; proof: make `startRefusal` return null for a null artifact and see it fail.
- CI-002 (only where the required flows finished): the same file's "refused where only another flow finished", on an artifact where a third flow finished and `idea` never ran; proof: let any finished flow run meet a requirement, whatever its id, and see it fail. The case of a going `idea` is a separate test of the order, since `flow-run-going` comes first.
- CI-004 (never twice): `test/app/requires.test.ts` "a flow never starts again on an artifact where it ran"; proof: drop the check and see it fail.
- CI-003 (refused when loaded): `test/domain/catalog-flow.test.ts` cycle and unknown-id tests; proof: drop the cycle pass, then the unknown-id pass, and see each fail.

**Target Platform**: as specs 007 and 008.

**Project Type**: changes to Studio and the Studio web app in the monorepo.

**Performance Goals**: none; a workspace has a handful of flows, and the cycle check is quadratic at worst.

**Constraints**: strict validation; no new table; the web app decides nothing Studio decides.

**Scale/Scope**: the example's two flows; the Pilot's handful of people.

## Constitution Check

Gate: must pass before Phase 0 research. Re-check after Phase 1 design.

- **I. Platform, Not Methodology**: pass. Which flow requires which is configuration in the workspace; no flow id is in Studio's or the app's code. `idea` and `change` appear only in the example workspace and tests.
- **II. AI Builds, People Decide**: pass. A requirement is met only by a finished flow run, whose steps all finished by people's approval; nothing about approvals changes.
- **III. Only Approved Work Runs**: not applicable; no execution.
- **IV. Deterministic Validation**: pass. Every refusal path has a deterministic test; the critical invariants have proofs that their tests fail without the behavior.
- **V. Safe Effects in Production**: not applicable.
- **VI. Isolated, Least-Access Agent Sessions**: not applicable; rounds are unchanged.
- **VII. Open, Vendor-Neutral and API-First**: pass. Everything the web app shows comes from the API (`requires`, `flows`, `startable`), so any client offers the same.
- **VIII. Evidence Over Claims**: pass. The browser walk is labeled as manual evidence outside the check, with no model call.
- **IX. Simplicity and Small Steps**: pass. No new table, port or dependency; the artifact's flows are derived from its flow runs. One new domain module, `requires.ts`, keeps the start rule in one place for the start and the read.

Owners: Studio owns the requirement, its validation and the API; the Studio web app only shows them.

## Project Structure

### Documentation (this feature)

```text
specs/009-flow-requires/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── api-change.md
│   └── workspace-change.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
apps/studio/
├── src/
│   ├── domain/
│   │   ├── flow.ts            # `requires` in the schema; resolved across the folder in loadFlows
│   │   ├── requires.ts        # new: startRefusal, artifactFlows, startable
│   │   ├── decisions.ts       # startFlowRun calls startRefusal
│   │   ├── view.ts            # artifactView adds `flows`; startable view
│   │   ├── errors.ts          # requirements-unmet
│   │   └── api.ts             # 409 for requirements-unmet
│   ├── app/operations.ts      # readArtifact adds `startable`
│   └── adapters/postgres-studio-store.ts  # old copies read with requires: []
└── test/
    ├── domain/catalog-flow.test.ts, requires.test.ts, api.test.ts
    ├── app/requires.test.ts
    └── example-workspace.test.ts

apps/studio-web/
├── src/
│   ├── domain/api.ts, artifacts.ts
│   ├── adapters/page/screens/Artifacts.tsx, Artifact.tsx
│   └── testing/workspace.ts, studio-api.fake.ts, studio-api.contract.ts, fixtures.ts
└── test/domain/artifacts.test.ts, test/integration/page.test.tsx

examples/workspace/flows/change.yaml
docs/architecture/studio.md, docs/product/workspace.md, docs/product/concepts.md, docs/status/build.md
specs/007-studio/contracts/api.md, specs/007-studio/contracts/workspace.md
```

**Ports**: none added or changed. The `StudioApi` port of the web app keeps its operations; its bodies gain fields, and its fake and contract suite follow.

**Structure Decision**: the rule is a pure function in Studio's domain, used by the start decision and the artifact view, as `docs/architecture/code.md` asks.

## Complexity Tracking

None.
