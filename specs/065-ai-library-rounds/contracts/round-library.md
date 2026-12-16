# Round/library contract

## Work request

At round creation Studio captures the considered library references. `payload.versions` includes them under a reserved safe name with stable ID-based safe paths; request JSON lists display names and their absolute paths, never internal hashes. Runner obtains bytes by the existing internal hash mechanism and mounts them read-only. Every retry uses the same captured entries. If a legacy in-flight round has an unknown snapshot, do not substitute the live library; fail safely unless the original snapshot can be reconstructed exactly.

Earlier versions remain in request history with their original structure and fields. At round creation their materialized and listed files exclude any file whose hash belongs to the library but is not in the frozen selection; `fields.json`, HTML and SVG remain available as version files even if their hash matches a library file. Freeze the resulting manifests and use them for every retry. Apply the same filter to the file list and materialization, including finished steps. Changes to library membership or selection after round creation do not affect retries.

## Result and history

Candidates are only the files a round writes under `files/` in its output folder (amended 2026-12-16, see the spec's Amendment); every other output file is version-only and is not validated as a library file. Generated `.txt`, `.md`, `.json`, `.pdf`, `.png`, `.jpg` and `.jpeg` candidates are validated against their extension and bytes, with case-insensitive extension matching; in particular a `.json` with a PNG signature is invalid, not a PNG admission. Other filenames whose content meets the existing library's plain-text rules are also eligible. Existing human-upload rules are unchanged. Reported size must match actual bytes. `fields.json`, HTML, SVG and unsupported content remain version-only. Invalid content for an accepted extension, missing/corrupt bytes, or quota overflow fails the entire attempt with a reason and the existing retry policy. No version, library admission or associated history/fact is committed for such an attempt. Names for nested outputs use safe basenames; the version retains paths. Duplicate hashes retain first library state/name and only one new admission is recorded for duplicates within a batch.

The existing transaction writes accepted version, admitted files, generated-origin history and component facts together. History identifies the round and resulting version; existing person-origin history and facts stay readable. No replay or stale result creates new entries.

## Studio API and web

Current and historical version responses expose `generationFiles`: either `null` (legacy unknown) or an array of public file metadata such as ID and name; `[]` is known empty. No content hashes are exposed by public responses. This is distinct from the current library selection and the approved selection attached to reactions. A no-start-skill version exposes the selection at its creation. Step and Version screens display the generation selection for the version they show, including unknown and empty states; Library displays current state and truthful person/round origin for history. Existing authentication and artifact visibility remain unchanged.
