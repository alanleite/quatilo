# Data model

## GenerationSelection

- `entries`: ordered immutable file references with library ID, original name, media type, byte size and internal content hash. Unique by content; paths delivered to Runner derive from stable IDs. `null` means unknown legacy selection; `[]` means known empty. Captured under artifact lock on round creation, including selection used to filter previous version files.
- A new Round stores this selection and the filtered earlier-version file manifests once; all its work items and retries use them even if library membership changes. A Version copies the selection on success; a no-start-skill initial Version records the selection at creation. Existing versions and in-flight rounds migrate to unknown, never to a fabricated empty selection.

## GeneratedCandidate

- Output retains its original safe relative path and hash in the version; an eligible library candidate has a safe display basename, actual bytes, verified content hash, actual size and validated media type. Accepted types and exclusions follow [contract](contracts/round-library.md).
- Deduplicate by hash across batch and existing artifact library before quotas. Existing entries keep their ID, name, metadata and considered state. New entries are considered; all retained sizes count towards the total, all considered entries towards count. Existing 10 MB / 20 / 100 MB limits apply.
- Only new hashes add to either quota; a duplicate-only batch leaves the quotas unchanged.

## LibraryAction

- `origin`: either a person with the existing person identity or a generated round with its round ID and resulting flow run, step and version; never represent generated work as a person. Existing human actions are preserved. Only genuinely new admitted files generate an admission history entry and relevant component fact.
- `selectionRevision`: advances when the considered set actually changes, invalidating older open-step reactions as already defined.

## Atomic transition

An active current attempt with readable and valid files, valid fields, and a batch fitting all limits transitions writing → recorded and commits version, library entries, history and events together. Invalid content or quotas mark the attempt invalid and use existing retry/failure rules with a clear reason, committing none of those version/admission effects. Late, interrupted and replayed results cannot admit files. External content blobs may remain unreferenced for existing cleanup.
