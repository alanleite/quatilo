# Research: Event Contracts

All decisions below follow `docs/architecture/decisions.md` and `.specify/memory/constitution.md`. The Technical Context of `plan.md` has no open items left. Zod behavior was checked with a scratch prototype against `zod@4.6.7` on Bun 1.4.5.

## R1. Schema library and version

- **Decision**: `zod` pinned to the exact version `4.6.7` (current `latest`, MIT) as a dependency of `@quatilo/contracts`.
- **Rationale**: `docs/architecture/decisions.md` names Zod 4. 4.6.7 is the newest stable 4.x. An exact pin keeps the exported files byte-stable: a Zod upgrade that changes its JSON Schema output shows up as drift in the same pull request as the upgrade.
- **Alternatives considered**: a caret range (rejected: an unreviewed minor could change exported output and fail the check on an unrelated change); Zod 3 (rejected: the decision says Zod 4).

## R2. JSON Schema export without a new dependency

- **Decision**: Use Zod 4's built-in `z.toJSONSchema(schema, { target: "draft-2020-12" })`.
- **Rationale**: No extra package. The prototype showed literals become `const`, strict objects become `additionalProperties: false`, required fields become `required`, and property order follows definition order, so output is deterministic.
- **Constraint that follows**: Every rule the contract enforces must be expressible as plain schema (literals, enums, required keys, strict objects, formats), never as `refine` or `transform`, so the exported file says exactly what the validator checks. Owner, actor kind and per-type required envelope fields are all expressed as literals and required keys.
- **Alternatives considered**: `zod-to-json-schema` (rejected: Zod 3 era, extra dependency).

## R3. Test typing

- **Decision**: Add `@types/bun` pinned to `1.4.5` (MIT; matches `packageManager: bun@1.4.5`) as a dev dependency of `@quatilo/contracts`, and include the package's tests in its `tsconfig.json`.
- **Rationale**: Tests call the typed API. Without Bun's types, `bun:test` imports fail typechecking, so tests would have to stay outside `bun run typecheck`, as `scripts/*.test.ts` are today. Typechecked tests catch API misuse that `bun test` (which strips types) does not.
- **Alternatives considered**: leave tests untypechecked (rejected: weaker evidence for the typed contract, Principle VIII).

## R4. Shape of an event on the wire

- **Decision**: One flat object: the envelope fields at the top level, with the payload under `payload`. Field names are camelCase: `order`, `id`, `type`, `version`, `time`, `producer`, `actor` (`{ kind, id }`), `artifact`, `artifactVersion`, `flowRun`, `causedBy`, `payload`.
- **Rationale**: This matches the storage decision (envelope in fixed columns, payload as jsonb), so the future persistence feature maps fields to columns one to one.
- **Value rules**: `id` and `causedBy` are UUIDs (`z.uuid()`). `time` is ISO 8601 with `Z` or an offset (`z.iso.datetime({ offset: true })`); a time with no zone or an impossible date is refused, as the prototype showed. `order` is a positive safe integer (`z.int().positive()`). `actor.id`, `artifact`, `artifactVersion` and `flowRun` are opaque non-empty strings until the features that own those identifiers define them. Producers are `studio`, `orchestrator`, `runner`; actor kinds are `person`, `component`, `agent-session`.
- **Alternatives considered**: a nested `{ envelope, payload }` object (rejected: no gain, and it diverges from the column layout).

## R5. Written form and read form

- **Decision**: For each type and version, the validator builds two strict object schemas from one definition. The written form has no `order` key, so a strict object refuses one. The read form requires `order`.
- **Rationale**: This is clarification 1, and strictness gives "order on write is refused" for free.

## R6. Order of checks and refusal categories

- **Decision**: `readEvent(input)` checks, in order:
  1. The input is a plain object (not `null`, an array or a primitive) with a string `type`; otherwise it is an **invalid envelope**.
  2. `type` is registered; otherwise it is an **unknown type**. The registry is a `Map`, so names inherited by plain objects, such as `constructor` or `__proto__`, are never found.
  3. `version` is a positive integer; otherwise it is an **invalid envelope**.
  4. The version is registered for the type; otherwise it is an **unknown version**. A version above the current one is not registered, so it is an unknown version too.
  5. The envelope matches the read form, including owner, actor kind and required optional fields; otherwise it is an **invalid envelope**.
  6. The payload matches its version's schema; otherwise it is an **invalid payload**. A missing `payload`, or one that is not a plain object, is an invalid payload on `payload`, not an invalid envelope.
  7. Older versions go through the converters one step at a time, and the output of each converter must pass the payload schema of the next version before the next converter runs. A converter that throws, or whose output fails the next version's schema, is refused as an **invalid payload**, with that step (`from`, `to`) in the details. Every envelope field other than `version`, including `order` and the optional fields, is carried over unchanged. Envelope rules are per type, so the envelope check in step 5 is the same for every version of a type and is not repeated after conversion.
- `validateEventForWrite(input)` runs steps 1 to 4. Right after step 4, a registered version older than the current one is refused as an **invalid envelope** on `version`, with a message that only the current version can be written. Then it runs steps 5 and 6 with the written form.
- **Result type**: a discriminated union with no exceptions: `{ ok: true, event }` or `{ ok: false, refusal }`. A refusal carries `category`, `issues: { path, message }[]` and the readable identity of the input: `id` when the input's `id` is a string, `type` when its `type` is a string, and `version` when its `version` is an integer. An unknown type has the issue path `type`, and an unknown version has the issue path `version`. Strict-object unknown keys are expanded so each issue names the offending key.
- **Rationale**: Readers only ever see the current version, and each failure has one category (FR-010, SC-002). Folding conversion failures into invalid payload keeps exactly the four categories FR-010 lists.
- **Alternatives considered**: throwing errors (rejected: callers must handle refusals as data and must not crash, per the spec's edge case on converters); a fifth "conversion failed" category (rejected: FR-010 fixes four).

## R7. Registry and converters

- **Decision**: `defineEventType({ type, kind, owner, envelope: { requires, actorKinds? }, versions: [{ version, payload }...], converters })`. `converters[n]` turns a version `n` payload into a version `n+1` payload. `createRegistry(definitions)` checks that:
  - versions run 1..N with no gaps;
  - every `n < N` has a converter;
  - no type appears twice.

  It throws a descriptive error naming the type and version otherwise. The production registry is `createRegistry([planApproved, sessionRun])` and is the only registry the public entry point exports. Tests build their own registry with a test-only type.
- **Rationale**: Completeness is checked where the registry is built, so a missing converter fails every test that loads the production registry, plus a dedicated test (FR-014, SC-005). The test-only type lives only in test files, so it can never be exported or accepted in production (FR-013).
- **Per-type, not per-version, envelope rules**: owner, actor kinds and required optional fields are defined once per type (YAGNI). A future version that needs different envelope rules adds that option then.

## R8. First payloads

- **Decision**: `plan.approved` v1 has an empty strict payload: the approval is fully described by the envelope (person actor, artifact, artifact version). `session.run` v1 has `{ instructions: string }` (non-empty): what the agent session is asked to do.
- **Rationale**: These are the smallest payloads that exercise one fact and one work item, with a payload field to validate on the work side (spec assumption). Later features grow them with optional fields or new versions.
- **Version 1.0**: In JSON, `1.0` parses to the number 1, so it is version 1, as the spec's edge cases state; the fractional case is tested with `1.5`. Text `"1"` is refused.

## R9. Export files and the drift check

- **Decision**:
  - **Files**: `packages/contracts/schemas/<type>.v<version>.json`, for example `plan.approved.v1.json`. Each holds the read form of that type and version (envelope plus payload) as JSON Schema draft 2020-12, with title `<type> v<version>`. The content is `JSON.stringify(schema, null, 2)` passed through the repository's own Biome formatter (`bun x biome format --stdin-file-path=packages/contracts/schemas/<file>`, run from the repository root so `biome.json` applies), so the export, the drift check and `bun run format:check` agree byte for byte.
  - **Code**: `packages/contracts/src/export.ts` has two functions. `renderSchemas(registry)` returns a sorted map from file name to formatted content. `compareSchemas(expected, dir)` returns the changed, missing and extra files. The formatter always receives the committed file path as its virtual path, even when the target directory is a temporary one, so output does not depend on where files are written. A Biome failure stops the export with its message.
  - **Command**: `packages/contracts/scripts/export-schemas.ts [--check] [--dir <path>]` writes the files and removes only stale files whose names match `<type>.v<number>.json`, or, with `--check`, compares them and exits 1 after naming each changed, missing or extra file. The default directory is the package's `schemas/`.
  - **Root scripts**: `contracts:export` and `contracts:check` in `package.json`. `scripts/check.ts` runs `contracts:check` in both full and fast mode, so CI and the pre-commit hook enforce it.
- **Read form**: the stored event is what other tools read.
- **Biome**: Biome's JSON formatter reflows arrays, for example `"required": [...]` onto one line, so raw `JSON.stringify` output fails `biome format`, as the prototype showed. The maintainer decided at plan approval not to exclude the generated folder, so the export formats its output with the repository's Biome, whose version is locked by `bun.lock`. A Biome upgrade that changes JSON formatting shows up as drift and as a format failure in the same pull request.
- **No freezing**: Per clarification 4, the check compares only the current output with the committed files. A change to an exported version is accepted once the files are exported again.
- **Alternatives considered**: excluding `packages/contracts/schemas` from Biome (rejected by the maintainer); Biome's JavaScript API package (rejected: a new dependency, when the installed CLI does the same); one folder per type (rejected: two files do not need hierarchy).

## R10. `scripts/check.ts` testability

- **Decision**: Keep the checks in one exported registry and extract an exported `checksFor(fast)` function that reads it, guarded by `import.meta.main` for execution. A fast test, `scripts/check.test.ts`, asserts that `contracts:check` is in both lists.
- **Rationale**: US3 scenario 5 needs a deterministic proof that the single check command includes the drift check. This is the smallest refactor that allows it.

## R11. Glossary

- **Decision**: Add a `## Communication` section to `docs/product/concepts.md` defining Event, Fact, Work item, Envelope and Actor, worded from `docs/architecture/communication.md`. A fast test in `packages/contracts/test/glossary.test.ts` asserts that the five bold terms exist. Verification also uses `bun run docs:check` and a reviewed screenshot of `/concepts`; the screenshot review is manual and labeled as such.
- **How we work**: At plan approval the maintainer decided that `docs/contributing/how-we-work.md` ("One command") gains the contracts drift check in its list of what `bun run check` runs, in this pull request (FR-020). Both pages get `bun run docs:check` and a reviewed screenshot.
