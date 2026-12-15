# Implementation Plan: Extensible Fields and Visual Review

**Branch**: `062-extensible-review` | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

## Summary

Extend the version field's stored validation rule and comments in Studio. Studio Web uses the same file and comment API on live and historical views, with a static HTML component and app-owned pins. The approved design is [Studio](../../docs/architecture/studio.md#the-catalog), merged in PR #100.

## Technical Context

- TypeScript, Bun, Zod, React and PostgreSQL as in the existing apps. Reuse Zod for the supported JSON Schema subset; use the already locked `parse5` 8.1.1 (MIT, no hosted service or cost) as a declared Studio Web dependency to parse HTML without loading browser resources.
- Keep the existing version file route. The web API adapter adds a text read with bearer authorization, its normal refusal handling and support for the standalone relay. Keep version-file responses as downloads; the preview never navigates to the file route.
- Studio keeps the schema in its existing `version_fields.value_type` JSONB column. Add a nullable `comments.anchor` JSONB column through the next Studio migration, part of ordered database preparation. No data rewrite, new port, routes or event types.
- One static HTML file per `mockup` field, marked by its version-relative path. The frame is fixed at the logical viewport size; the surrounding container can scroll the whole frame. A host button layer captures normalized positions and shows pins, without reading the frame DOM or running a helper in it.

## Constitution Check

- I, II and III: new configuration is workspace data; version content and permissions remain immutable or server-verified, comments do not react or approve, and approval semantics stay unchanged.
- IV, VI and VIII: test both valid and refused values and comments through actual entry points. Verify effective preview isolation and the pin flow in a disposable browser. Integration uses only disposable services and scripted model responses.
- V: no production effects or rollout changes.
- VII: both clients and Studio Web use the same routes and shapes; no vendor dependency.
- IX: reuse value-type storage, comment transactions, the file API, the existing client map and comment composer. Parsing with `parse5` is necessary because an inert browser DOM parser may fetch subresources and raw HTML admits browser navigation. Zod is already a Studio dependency. See [research](research.md).

## Project Structure

- `apps/studio/src/domain`: catalog and schema rules, version creation and input validation, comment target checks, API and round projections. `src/app` uses the same locked StudioStore write. `src/adapters/postgres-studio-store.ts` maps the new comment column. The fake stores the same record. Exercise the existing StudioStore contract suite against fake and PostgreSQL.
- `apps/studio-web/src/domain`: data shape and stable position decisions; the HTTP adapter and StudioApi fake implement the same bearer file read and optional anchor. The common field UI passes a JSON value and renderer props, selected version files, comments and an optional pointer-selection action. `src/adapters/page` owns HTML parsing with `parse5`, the iframe and the live/history views.
- `examples/workspace`: add the `mockup` catalog entry and short round guidance so AI can add it when a suitable HTML file exists. Existing example flow definitions are unchanged.
- `specs/007-studio/contracts`, `docs/status/build.md` and the active spec record the actual public contract and delivery.
