# Offline upgrade from a release bundle

**Status**: Implemented

An operator who can download a release transfers `release.json` and the archive
for the installed platform to a machine without GitHub credentials, then runs
`quatilo upgrade --from <folder>`. See [Distribution](../../docs/architecture/distribution.md).

## Acceptance

- An explicit `--from` uses only the supplied folder and requires its
  `release.json` and the archive named for the installation's platform. No
  GitHub lookup, credentials or fallback are needed.
- The operator trusts the downloaded manifest and transfers it over an
  authenticated channel; that replaces fetching authenticated GitHub metadata
  on the target host. The CLI checks manifest structure, commit and platform,
  archive and file digests, and any configured signature verifier. Missing or
  malformed metadata, incorrect archives and non-regular files are refused
  before services change.
- A verified candidate follows the existing validation, drain, backup, migration
  and rollback path, including the comparison with the installed version.
  The online command retains its behavior without `--from`.
- For the first offline upgrade from a version without `--from`, the operator
  verifies the archive before extracting the candidate CLI. They run
  `./quatilo upgrade --from <folder> --data <installed-data>` to coordinate
  the existing installation.

## Deployment Context

A binary-managed installation has a local dedicated database and managed
services. An operator downloads the private release using GitHub access on a
different machine and transfers the manifest and matching platform archive.

## Out of Scope

Automatic transfer, a new signature policy, using bundles from an untrusted
source, changing version selection policy, and adopting non-managed installations.
