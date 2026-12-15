# Implementation Plan: Opt-in GitHub App commit signing

**Git Branch**: `099-github-signed-commits` | **Date**: 2026-12-15 | **Spec**: [spec.md](spec.md)

## Summary

Add `signedCommits: true` as a service setting. Reuse the Runner's staged local Git commit as the exact candidate. The repository adapter uploads changed blobs and the tree delta and creates a detached commit using the App installation credential. It requires matching Git object identities, verification, tree and ordered parent SHAs, and fetches the new commit by SHA. The app then uses the existing per-branch lease and pull request path. No temporary remote branch.

## Technical Context

TypeScript, Bun, system Git, and GitHub REST behind the existing Runner Repositories port. Use the working tree's staged Git objects, not a second filesystem walk: Git has already applied ignored paths, filters, content and modes. Preserve Git's native modes and changed bytes, including binary files, and compare GitHub's resulting tree. Send no author, committer or signature override. With no candidate, create no signing objects and refuse to move an existing branch to a different prepared head. Refuse a non-fast-forward replacement in signed mode. If the signed push fails without a definite lease refusal, read the remote head before treating the push as confirmed; never repeat a write against an unknown head. Existing pushes remain individually recorded.

## Constitution Check

- I–III: The company opts in per service; the Runner signs what Git staged without approving work or changing the Orchestrator's approval checks.
- IV–V: A failed or unverifiable candidate has no reference update. The existing lease handles concurrent pushes; the signed path requires fast-forward ancestry.
- VI: Credentials and Git data remain outside the session, and response diagnostics never contain request bodies or credentials.
- VII–IX: Uses the existing code host and ports. Deterministic contract and use-case tests demonstrate actual branch effects. The live test and its limitation are documented.
- No exceptions after design.

## Project Structure

- `packages/contracts/src/domain/workspace/services.ts` validates the optional setting.
- Runner `src/domain/code.ts` carries the setting in the existing prepared repository. `src/app/run-step.ts` requests signing through the Repositories port for an opted-in service. `src/main.ts` supplies the same validated code host API URL and App token provider.
- Extend the Repositories port in `src/ports.ts` and `src/adapters/git-repositories.ts`, with GitHub Git Database HTTP handling in a Runner adapter. The existing `src/testing/repositories.fake.ts`, `src/testing/repositories.contract.ts` and their fake and Git-backed integration entry points exercise behavior. The integration proof uses a local bare Git repository and a local Git Database stand-in; no automated test makes a live GitHub write.
- Update Runner and Orchestrator architecture where their descriptions of publication are affected, Product Workspace and Build status, and the shared service and Runner repository contracts.

## Complexity Tracking

None.
