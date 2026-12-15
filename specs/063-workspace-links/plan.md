# Implementation Plan: Keep workspace environment files out of sessions

**Git Branch**: `063-workspace-links` | **Date**: 2026-12-14

**Spec**: [spec.md](spec.md)

## Summary

The Runner scans the workspace for every named environment file, records each
target's device and inode, then copies neither those files, hard-linked aliases,
nor symbolic links. It refuses a credentials folder containing an environment
file, a symbolic link, or a hard link to a workspace environment target. A
failure to inspect stops the copy.
An unsuccessful copy produces the existing `runner-failed` diagnostic and
starts no container.

## Technical Context

- TypeScript and Bun; existing filesystem operations and Docker, no dependency.
- Disk tests exercise the real adapter; a real container verifies its mount.
- CI-001: add environment aliases to `run-folders.contract.test.ts` and
  `run-as-user.test.ts`. Before implementing, the disk test failed on
  `.env.local`'s hard link; after the fix it must pass.
- The operator keeps the workspace unchanged during copying; an external actor
  mutating it concurrently is outside this change's deployment context.

## Constitution Check

Before and after design: I pass (workspace-agnostic); II–III not applicable
(no approvals); IV pass (deterministic failure and success tests); V not
applicable (no production effects); VI pass (reduces session access, real
container proof); VII pass (no vendor dependency); VIII pass (evidence labels
the limits); IX pass (existing adapter and tests). No new component, port,
dependency or cross-cutting technology.

## Project Structure

- `apps/runner/src/adapters/disk-run-folders.ts`: filesystem filtering behind
  existing `RunFolders` port.
- `apps/runner/test/integration/run-folders.contract.test.ts`: real disk and
  credentials alias regression.
- `apps/runner/test/integration/run-as-user.test.ts`: real session container.
- `docs/architecture/runner.md` describes filtering;
  `docs/status/build.md` records the concurrent-mutation limitation.

The existing RunFolders port, fake and contract suite are unchanged:
`apps/runner/src/ports.ts`, `src/testing/run-folders.fake.ts`,
`src/testing/run-folders.contract.ts` and `test/run-folders.contract.test.ts`.
The disk-specific integration test adds cases beside the shared contract suite.
No new port is needed.

## Complexity Tracking

None.
