# Implementation Plan: Studio Web flow steps

**Branch**: `034-studio-web-flow-steps` | **Spec**: [spec.md](spec.md)

## Summary

Keep flow decisions in Studio. Adapt the reference client to show the current and finished steps, the right actions for editable or reviewable versions, neutral input wording, wrapped text and configured navigation labels.

## Technical Context

TypeScript, Bun and React are existing decisions. No storage, API or dependencies change. Fast domain and server-rendered page tests cover the states and failure paths; browser-pool captures cover the requested light/dark and desktop/mobile matrix. The complete check is the gate.

## Constitution Check

- I: pass, behavior derives from generic step states and workspace navigation.
- II–III: pass, Studio retains approval and action authority.
- IV: pass, deterministic tests cover validation, pending reactions and reviewable versions.
- V–VI: not applicable, no deployment effects or agent isolation change.
- VII: pass, the client continues to use the existing API.
- VIII: pass, record test and screenshot evidence; fixture captures are not production tests.
- IX: pass, reuse existing views and dependencies.

The check remains valid after design. There are no critical invariants or new cross-cutting decisions.

## Project Structure

`apps/studio-web/src/domain/` holds any presentation decisions; `src/adapters/page/` renders them and styles fields; `test/` and `test/integration/` exercise the behavior. Prod flow and navigation are fixtures. Update Status if outdated.

**Ports**: None added or changed; the existing Studio API adapter, fake and contract suites remain unchanged.

## Complexity Tracking

None.
