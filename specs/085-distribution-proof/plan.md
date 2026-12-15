# Implementation Plan: Distribution proof

## Technical Context

Reuse the Bun release publisher, GitHub Releases, compiled bundles, Docker
PostgreSQL, systemd user services, and the Runner's existing offline validator.
Distribution tooling and the CLI own this work; Studio supplies the account and
login, and the Runner owns address validation and preview publication.

## Constitution Check

The release job requires deterministic evidence before publication (IV, VIII).
The Runner keeps its existing network and address constraints (VI). The CLI
updates its existing configuration adapter and port, with the existing fake
and tests. No new runtime, dependency or cross-cutting technology (VII, IX).

## Design

- Keep the release write bound to the release ID returned by creation or found
  on initial inspection. Read by ID for subsequent checks so an eventually
  consistent collection cannot turn a newly created draft into a refusal.
  Keep the asset, tag and commit validation, and identify failed stages in logs.
- Queue publication across releases while keeping platform builds parallel.
  Start predecessor selection and proof after entering the publication queue.
  Use the nearest published predecessor on the candidate's first-parent history,
  excluding the candidate, drafts and prereleases. Do not pick GitHub's `latest`
  marker or silently fall back past a missing/incomplete selected predecessor.
  Refuse when there is no predecessor in this established repository. Run the
  proof on the exact packages intended for release with the candidate bootstrap
  CLI so even a predecessor older than `--from` can use the documented path.
  Prepare the systemd user manager, Docker and the pinned session image. Give
  the disposable services no GitHub credential. Gate every release write on a
  passing proof step in the same job.
- Use a second mode of the existing installed-Runner configure command when
  the flag is present. Apply the preview address through the existing atomic
  configuration path without changing code host credentials. Check the optional
  install and configure arguments against the same RFC 1918 schema as the
  Runner, before effects; keep the existing local configuration validation.
- Update the operator instructions, Build status, Releases, and the release
  maintainer's workflow notes. Preserve the dated Pilot post.

## Validation

Synthetic publisher regression with a stale release list, CLI refusal and
configuration tests (including installation), focused disposable install/upgrade
and Docker LAN preview integration, full synthetic checks, and visual review of
changed site pages. For the release-gate invariant, exercise an invalid input and
check that the ordinary successful-step dependency cannot publish after proof
failure. The hosted workflow itself runs for the landed commit.
