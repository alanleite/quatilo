# Feature Specification: Distribution proof

**Feature Directory**: `specs/085-distribution-proof`

**Status**: Implemented

## User Scenarios & Testing

1. A release maintainer gets the complete GitHub Release on the first run even
   if the release listing is stale just after draft creation. A rerun resumes a
   matching partial draft, leaves a complete published release alone, and refuses
   unknown or conflicting state. Test these transitions without a live write.
2. An operator can upgrade from the preceding published bundle. Before publishing
   a candidate, CI installs the preceding Linux x64 bundle with disposable services
   and PostgreSQL, creates a Studio account, upgrades with `quatilo upgrade --from`,
   checks the active version and service health, and signs in using the same
   account. A failed or missing proof blocks publication.
3. An operator uses `--preview-host <private-ipv4>` (RFC 1918 only) on `quatilo install` or
   `quatilo configure` to enable or change the installed Runner's preview address.
   An absent flag retains current behavior. The configure flag changes only the
   preview setting and restarts only the Runner; it needs no code host credentials.
   Invalid values are refused without applying them. Test an installed Runner and
   an actual preview bound to a private address on the Docker host.

## Critical Invariants

- No draft becomes public unless both archive digests match the release index and
  the preceding-bundle upgrade proof succeeds.
- A preview never publishes on an unspecified, wildcard, or public address.

## Deployment Context

Protected `main` in the private Quatilo repository; GitHub-hosted Linux x64 for
the upgrade proof. Existing installations run user services on Linux or macOS.
Previews are already opt-in on the Runner's private IPv4 address.

## Incident Cleanup

Verify the known failed-run releases are still empty and unpublished before
deleting those drafts. Do not delete their tags.

## Out of Scope

Public signing, downgrade or multi-hop upgrade policy, a macOS publication gate,
preview authentication or Runner/session network changes, and deployments to
Quatilo Prod or a pilot company's installation.
