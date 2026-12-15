# Research: Artifact file library

## R1: One locked decision

- **Decision**: Use Studio's existing artifact lock for attachment, quota and selection decisions, reactions and finishing.
- **Rationale**: `apps/studio/src/app/context.ts` and `apps/studio/src/adapters/postgres-studio-store.ts` already serialize artifact changes and archive checks. Separate locking would permit quota and approval races.
- **Alternatives considered**: A separate library lock risks inconsistent ordering with reactions and archiving.

## R2: Durable content and history

- **Decision**: Extend the shared content boundary and owned migration/grant for Studio writes; coordinate content and library metadata atomically with the artifact transaction. Scope operation identifiers to artifact and person; persist a request fingerprint and result so exact retries replay and conflicting reuse is refused, including for refusals.
- **Rationale**: `packages/content-store/src/adapters/postgres-content-store.ts` currently opens its own transaction, and Studio has only read permission. Content deduplication alone cannot distinguish a lost-response retry from a deliberate reattachment that must be recorded.
- **Alternatives considered**: An independent write followed by metadata permits orphan bytes and cannot prove atomic rollback; treating every reupload as a no-op loses required history.

## R3: Verify exactly what was approved

- **Decision**: Reactions record an opaque selection revision and internal hashes; finish facts carry the exact approved file references. The Orchestrator verifies the reactions and finish snapshot and creates safe collision-free Runner paths.
- **Rationale**: `apps/orchestrator/src/domain/approval.ts` currently checks version and reaction only. Looking up the current selection can substitute different contents after approval.
- **Alternatives considered**: Trusting only the finish payload cannot prove it matches what people approved.

## R4: Binary web boundary

- **Decision**: Extend existing authenticated Studio API and web `StudioApi` port for bounded binary upload/download, plus proxy and fake/contract tests. Render the same library in both generic and cycle views and show the selected files at reaction time.
- **Rationale**: `apps/studio-web/src/adapters/http-studio-api.ts` uses JSON and `apps/studio-web/src/adapters/proxy.ts` currently buffers requests; `Artifact.tsx` has two distinct views.
- **Alternatives considered**: Plain unauthenticated download links and unbounded buffering do not meet permissions or limits. The existing standalone relay is string-only; mock visual captures do not prove binary transport.

Type validation checks PNG, JPEG and PDF signatures; text and Markdown require valid UTF-8, and JSON additionally requires valid JSON syntax. Downloads are attachments with a safe name and `nosniff`. These choices were approved by the lead on 2026-12-14.

## R5: Upgrade

- **Decision**: Append coordinated migrations and preserve legacy facts and approvals as their existing empty-library state, with explicit tests and no rewriting.
- **Rationale**: `scripts/db-prepare.ts` verifies frozen baseline checksums. A missing historical selection must never be interpreted as approval of new contents.
- **Alternatives considered**: Editing baseline or backfilling old facts breaks upgrades or historical evidence.

Research agents inspected code only; no integration or live provider was run. The exact adapter signatures and wire schemas are defined in the contracts and verified in implementation.
