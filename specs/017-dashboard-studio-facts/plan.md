# Implementation Plan: The dashboard reads Studio's facts

**Branch**: `017-dashboard-studio-facts` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

## Summary

A new pure module, `apps/dashboard/src/domain/studio-facts.ts`, indexes the names on the board (flows by flow run, steps and rounds from the `session.run` items' request) and describes each Studio fact: who, chip, kind, sentence, subject, version and the item of its round. The filter gains an artifact; facts are filtered by a domain function. The client draws the rows and the new select from them. No port, read, table or server change.

## Technical Context

**Language/Version**: TypeScript on Bun, as `apps/dashboard`.

**Primary Dependencies**: `@quatilo/contracts` as a dev dependency, only to validate the Studio facts of the test seed.

**Storage**: none changed.

**Testing**: domain tests (`test/domain/studio-facts.test.ts`, `test/domain/view.test.ts`); the `DevDatabase` contract suite on the fake and on PostgreSQL with a Studio seed.

**Constraints**: the client only draws; every decision is a domain function; read only.

## Constitution Check

- Pure domain, infrastructure behind ports: the new module is pure, the port is unchanged. Pass.
- Deterministic checks and failure paths: unexpected payloads and missing names are tested. Pass.
- Docs current: How we work (dashboard section) and `apps/dashboard/AGENTS.md`; Status names no dashboard. Pass.

## Design

**Names** (`studioNamesOf(items, facts)`): flow by flow run, from `flow-run.started`'s `payload.flow` or a `session.run` item's `payload.input.flowRun.flow`; step names by `<flow run>/<step>` from `payload.input.step.name`; rounds by `<flow run>/<step>/<number>` from `payload.input.step.{id,version}`, the newest item by `seq`.

**Story** (`studioStoryOf(fact, names)`): null for a fact that is not Studio's or whose payload lacks its step; otherwise `{ by, chip, kind, text, subject, number, itemId }`. Kinds: `approval`, `revision`, `version`, `lifecycle`, `failure`, mapped by the client to the existing chip classes `ok`, `warn`, `info`, `end`, `bad`.

**Filter**: `TimelineFilter.artifact`; `TimelineRun.artifact` from the item; `factMatches(fact, run, story, filter)`; `filterOptions(runs, facts, names)` for the flow run and artifact selects.

**Page**: `translate="no"`, `<meta name="google" content="notranslate">`, `class="notranslate"`; the "Runner/Machine" column becomes "By"; the attempt column shows `v<N>` for a version.

## Project Structure

```text
specs/017-dashboard-studio-facts/   spec.md, plan.md, tasks.md
apps/dashboard/src/domain/{studio-facts.ts,view.ts,timeline.ts}
apps/dashboard/src/adapters/page/{client.ts,page.html}
apps/dashboard/src/testing/{seed.ts,dev-database.contract.ts}
apps/dashboard/test/domain/{studio-facts.test.ts,view.test.ts}
apps/dashboard/{AGENTS.md,package.json}, docs/contributing/how-we-work.md
```

## Complexity Tracking

None.
