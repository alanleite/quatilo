# Research

## Snapshot transport

**Decision**: Reuse `session.run.payload.versions`; create a reserved collision-safe input version name and collision-safe paths derived from library IDs, exposing paths and names in the request. Store the selected identities and hashes and filtered earlier-version manifests on the round at creation and copy the selection to the version. Use those manifests on retry, not the live library; never filter `fields.json`, HTML or SVG.

**Rationale**: `apps/runner/src/domain/layout.ts` materializes version files and `container-spec.ts` mounts versions read-only. `step-request.ts` requires unique safe version names and nonconflicting paths. Library names are not unique. Retry in `decisions.ts` calls `roundWork` again, so computing from current library would drift.

**Alternatives**: A new Runner request field and mount adds cross-component contract and adapter work; using filenames alone collides.

## Admission and validation

**Decision**: Read result bytes through `ContentStore`, verify found content and its actual size/hash, classify candidate extensions separately from excluded output, validate every candidate using the existing library validation rules, then make one pure batch decision under the artifact lock. Deduplicate against the library and within output by content hash, retaining the first library name and state. Advance selection revision only for new files. Record version, new entries, generated history, facts and queue effects in the shared transaction; invalid results follow the existing retry with problems.

**Rationale**: `handle-fact.ts` currently reads only `fields.json`; `attachLibraryFile` deliberately reconsiders existing files and is inappropriate for generated duplicates. `library-file.ts` detects binary signatures before testing JSON: a PNG named `.json` is currently accepted as PNG. Generated candidates must validate content against their accepted extension, including this case, without changing human-upload rules. Check reported size against actual bytes. `context.ts` allocates only 24 IDs; a batch plus facts and retry can exceed that, so size allocation to the actual decision rather than silently exhausting IDs. Artifact lock serializes manual changes and result admission.

**Alternatives**: Applying attachment one-by-one risks partial writes and changes disregarded state; trusting reported size or hash omits corrupt content.

## History and compatibility

**Decision**: Add a generated origin to library history with round/version identity and a component actor, not a fabricated person. Extend event schema compatibly and regenerate schemas; preserve old human rows/events. Store nullable snapshot for pre-upgrade rounds/versions; null means unknown, an empty list means known empty. A no-start-skill initial version stores the current selection.

**Rationale**: migration `002-artifact-library.sql` and `LibraryAction` require a person; `artifact.file-changed` requires a person. The current UI warning explicitly says rounds cannot read library files, and `view.ts`'s `consideredFiles` represents current/approved selection, not generation.

**Alternatives**: An empty default invents history; using `studio` as a person misattributes the action.

## Material implementation checks

Choose and test a reserved version name that cannot collide with actual `versionName` output, and stable ID-based paths that satisfy Runner constraints. Establish exact generated extension mapping from the existing library's intended types and preserve human-upload semantics; nested output uses a safe basename for library display while retaining full version path. Historical unknown round snapshot must not be replaced with the live selection during retry: fail safely if an in-flight legacy retry cannot reconstruct its original request. Validate these details during implementation and surface any architecture conflict before changing product semantics.

Evidence is repository inspection, not an executed prototype or an end-to-end test.
