# Implementation Plan: The Studio web app shows the cycle

**Branch**: `014-app-cycle-view` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

## Summary

A JSON navigation file in the web app's folder names the cycle's stages, journey, primary action, title source and meters. A pure domain module checks it against `GET /flows` and either resolves it or falls back to today's generic screens; another pure module decides, from `GET /artifacts`, `GET /artifacts/{id}` and step reads, each artifact's stage, the counts, boards, sections, the journey, the next action, Home's open steps, the title and the meter. New screens (Home, board, section, How it works) and the journey on the artifact screen render those models with the copied design-system kit; the step screen gains the eyebrow, the journey in its sidebar and the meter. Studio, its API and every other module are unchanged.

## Technical Context

**Language/Version**: TypeScript on Bun, React 19, as `apps/studio-web` today.

**Primary Dependencies**: none added. The navigation file is JSON, imported by the page as text (`with { type: "text" }`), so `Bun.build` bundles it when the server starts whatever it holds, and the domain parses it: a file that is not valid JSON still builds and falls back (checked on Bun 1.4.5: a text import of `{ not json` builds and yields the string). JSON, not YAML, because the app declares no YAML library and adds no dependency.

**Storage**: none.

**Testing**: fast domain tests in `apps/studio-web/test/domain/`; render tests with `react-dom/server` in `test/integration/cycle-page.test.tsx` from `src/testing/cycle-fixtures.ts`, and today's in `page.test.tsx`; the start sequence on the fake in `test/integration/start.test.ts`; captures in the disposable browsers through `/standalone` and its relay, against `quatilo up` with a workspace holding the cycle's flow ids.

**Constraints**: only the Studio API as on `main` (FR-011); the app imports no other app or package (`test/manifest.test.ts`); decisions pure in `src/domain/`; no flow, step or field id in code outside the navigation file and fixtures (FR-001, `apps/studio-web/AGENTS.md`).

**Scale**: pilot, tens of artifacts. Reads per screen: every signed-in screen reads `GET /flows` and `GET /artifacts`, whose items already carry each artifact's flow runs with their steps' states and versions (`specs/007-studio/contracts/api.md`), so stages, counts, boards and sections need no other read; titles take one `GET /flow-runs/{id}/steps/{step}` per artifact where the title's flow ran, once per account while the app is open when the step finished; Home also one step read per open step; the artifact screen `GET /artifacts/{id}` and one step read for its current step.

## Constitution Check

- I. Platform, not methodology: the stages, journey, flows and steps live in a file the company edits; with another workspace the app falls back to generic screens, so no process is fixed in code. Pass.
- II. AI builds, people decide: unchanged; the app offers reactions only where Studio's actions allow, and Studio decides again. Pass.
- IV. Deterministic validation: every decision is a pure function with tests, including the fallback and refused reads. Pass.
- VII. API-first: the reference client uses the same API, unchanged. Pass.
- VIII. Evidence: the extra reads, the left-out screens and the captures are stated in the pull request. Pass.
- IX. Simplicity: no new dependency or port; two domain modules and four screens. Pass.
- Components: Studio web app only; Studio unchanged; nothing of the Orchestrator. Pass.

## Design

**Navigation file** (`apps/studio-web/src/adapters/page/navigation.json`, format in [contracts/navigation.md](./contracts/navigation.md)): imported by `main.tsx` as text and passed to `App`, so the page decides nothing about it but through the domain. It lives under the page adapter because the architecture check lets an adapter import only adapters, ports and the domain.

**Domain** (`src/domain/navigation.ts`): `readNavigation(text)` parses the text and checks the shape, answering the navigation or its problems, among them text that is not JSON and a flow named in two stages; `resolveNavigation(text, flows)` also checks every named flow, step and field against `GET /flows` and answers `{ mode: "cycle", navigation }` or `{ mode: "generic", problems }`.

**Domain** (`src/domain/cycle.ts`): `latestRun`, `stageOf`, `stageCounts`, `board`, `sectionArtifacts`, `journey`, `nextAction`, `openForMe`, `titleOf`, `meter`, `flowRows` (How it works), each over the API's types and the resolved navigation.

**Routes** (`src/domain/route.ts`): `#/` Home, `#/artifacts` All artifacts, `#/stages/{stage}` a board, `#/stages/{stage}/{section}` a section, `#/how-it-works`; today's artifact, step and version routes unchanged; anything unknown is Home. In generic mode Home renders today's artifacts list.

**Page** (`src/adapters/page/`): `App` loads the flows and artifacts once per route change and keeps a title cache for the signed-in account, decided by a pure function in `cycle.ts`: a title read from a finished step is kept, any other is read again on each route change, and the cache is emptied when the account signs out or another signs in; it is shared through the existing context, and the sidebar and Home show a loading state until the flows arrive; `shell.tsx` draws the cycle's sidebar or today's; new screens `Home.tsx`, `Board.tsx` (board and section), `HowItWorks.tsx`; `Artifact.tsx` renders the journey in cycle mode and today's view in generic mode; `Step.tsx` adds the eyebrow, the journey in its sidebar and the meter, keeping its handlers. Styles: the design system's `cz-init-row`, `cz-segmented` and `cz-stat` copied into `styles/components.css`, and the cycle's own pieces (stage cards, journey cards, board columns, meter) in `styles/cycle.css` with the `app-` prefix, from the mockups' tokens.

## Project Structure

```text
specs/014-app-cycle-view/   spec.md, plan.md, tasks.md, contracts/navigation.md
apps/studio-web/src/adapters/page/navigation.json
apps/studio-web/src/domain/{navigation.ts,cycle.ts,route.ts}
apps/studio-web/src/adapters/page/{App.tsx,shell.tsx,main.tsx,studio.tsx,cycle-hook.ts,start.ts}
apps/studio-web/src/adapters/page/screens/{Home.tsx,Board.tsx,HowItWorks.tsx,Artifact.tsx,Artifacts.tsx,Step.tsx}
apps/studio-web/src/adapters/page/styles/{components.css,cycle.css}
apps/studio-web/src/testing/cycle-fixtures.ts
apps/studio-web/test/domain/{navigation,cycle,route}.test.ts
apps/studio-web/test/integration/{cycle-page.test.tsx,start.test.ts}
apps/studio-web/AGENTS.md, docs/architecture/studio.md, docs/status/build.md
```

## Complexity Tracking

None: no new dependency, port, module or component.
