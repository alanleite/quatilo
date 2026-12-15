# Implementation Plan: Clear feedback after a reaction

**Branch**: `011-reaction-feedback` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

## Summary

Studio's `react` decision returns no change, fact or work when the person's latest reaction on the version has the same kind, roles and snapshot; the web app's step page decides, from the step read it already gets, the person's current reaction, what the rule still waits for and the labels of the two buttons, and the screen shows them in the Approval panel. No API body, table, port or dependency changes.

## Technical Context

**Language/Version**: TypeScript on Bun, as `apps/studio` and `apps/studio-web`.

**Primary Dependencies**: none added.

**Storage**: none changed; a no-op writes nothing.

**Testing**: Studio's fast API tests on its fakes (`apps/studio/test/app/steps.test.ts`), counting reactions and facts; the web app's `StudioApi` contract suite (`apps/studio-web/src/testing/studio-api.contract.ts`), run on the fake and on Studio over the development database; the web app's domain tests and screen renders; screenshots in the disposable browsers through `/standalone`.

**Constraints**: a decision stays a pure function in `src/domain/`; the web app decides nothing Studio decides, it only explains Studio's answer.

## Constitution Check

- Pure domain, infrastructure behind ports: the no-op is in `decisions.ts`; the page model in `step-page.ts`. Pass.
- Every check deterministic; failure paths tested: refusals before the no-op keep their tests, new tests for each case. Pass.
- Docs current: `docs/architecture/studio.md` ("Reaction"), `specs/007-studio/contracts/api.md` (React) and `docs/status/build.md`. Pass.

## Design

**Studio** (`apps/studio/src/domain/decisions.ts`, `react`): after the revision-skill and required-input checks, find the person's latest reaction on the target version; when its kind equals the request's, its roles equal as a set and its snapshot equals the new snapshot as JSON with keys sorted, return `{ changes: [], facts: [], work: [], state }` with the step's current state.

**Web app fake** (`apps/studio-web/src/testing/studio-api.fake.ts`): the same comparison before pushing a reaction.

**Web app domain** (`apps/studio-web/src/domain/step-page.ts`): `StepPage` gains `feedback` (the person's reaction line, whether it counts, what the rule waits for or that AI is writing the next version) and a `label` on each `ButtonState`. The person's reaction is their entry in `current.reactions`; their inputs differ from it when a field's current value (draft or saved, empty as absent) differs from the snapshot.

**Web app screen** (`apps/studio-web/src/adapters/page/screens/Step.tsx`, `RulePanel`): shows `feedback` above the reactions, shown on an open and on a writing step, and the buttons' labels and notes.

## Project Structure

```text
specs/011-reaction-feedback/   spec.md, plan.md, tasks.md
apps/studio/src/domain/decisions.ts
apps/studio/test/app/steps.test.ts
apps/studio-web/src/domain/step-page.ts
apps/studio-web/src/adapters/page/screens/Step.tsx
apps/studio-web/src/testing/{studio-api.fake.ts,studio-api.contract.ts,fixtures.ts}
apps/studio-web/test/  domain and page tests
docs/architecture/studio.md, specs/007-studio/contracts/api.md, docs/status/build.md
```

## Complexity Tracking

None.
