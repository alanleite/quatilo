# Research: distribution and upgrade

## Distribution and trust

The repository is private. GitHub's
[artifact attestation documentation](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations)
requires Enterprise Cloud for private-repository attestations. On December 14 the
maintainer chose to trust Releases from the authenticated private repository.
The client checks GitHub metadata, requires authorized access to the private
repository, verifies the index and archive digests, and does not send a repository
token to redirected asset hosts. This is trust in GitHub and the repository
publisher; it is not independent proof of authorship.

`release-publish` uses a draft while assets are incomplete. The workflow builds
with read permissions and publishes with contents write access. A read-only
repository check confirmed Actions is enabled and that GitHub's repository-wide
immutable-release setting is disabled. The workflow never overwrites a published
release; it does not change repository settings.

## Installation choices

The Linux package uses Bun's x86-64 baseline target because the first installation
cannot require AVX. The asset name remains `quatilo-linux-x64.tar.gz`.

Only fresh managed installs are supported. An older Runner cannot parse
`--control`; a source-based service may need a wrapper or different launch
arguments. Restoring only the executable tree would not restore those
definitions. The first production target is a new installation; no legacy system
is changed as part of this work.

The Runner can hold a drained PID until supervisor stop. A restarted Runner sees
the persistent fence and does not claim work, but it cannot prove that the
previous process finished. The supervisor also holds automatic startup while the
database and package may be out of step. A transient systemd service has no
persistent fragment after stop and is refused.

## Database

The database and volume belong to one installation and listen on loopback. After
writers stop, `pg_dump` runs inside that container. Spec 040 serializes and
applies the ordered registry in a transaction with its recorded history.
Migration 002's generated SQL is compiled into `db-prepare`; the other SQL files
are packaged. The new binary is not started after a failed migration. Recovery
requires the old executable to confirm its exact history without changing it.
