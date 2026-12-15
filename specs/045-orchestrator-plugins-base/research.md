# Research

## Contracts and scripts

A design note from an earlier internal prototype, outside this repository, distinguishes a contract the engine must interpret from company procedures. The goal adopts both. No legacy code is copied; its contracts are not automatically current decisions.

## Isolation

Decision: a separate process with a clean environment and no inherited handles per invocation. This contains inherited environment and process failures, not the filesystem or network. Providers are company-selected trusted code. An operating-system sandbox is deferred.

Alternatives: same process cannot filter the inherited environment or contain failure; a sandbox would add a separate confinement capability outside this goal.

## Registry and startup

Decision: a single workspace `plugins/plugins.yaml`; missing directory means no configured capabilities, preserving current workspaces. Every declared entry must resolve under the workspace's `node_modules`, advertise the exact contract version and its capability before the fact reader starts. The host snapshots declarations on startup; changes take effect after restart.

The manifest check uses the same isolated process invocation, environment and timeout as operations. Every response repeats its capability and version, which the host rechecks. Missing declared variables, duplicate capabilities, malformed names, reserved runtime environment names and invalid timeouts refuse startup. A variable name may be shared by providers only if each declares it. The child has no inherited environment at all; the host invokes Bun by absolute executable path.

Alternative: accepting missing or incompatible declarations at startup risks a launch selecting a nonexistent provider.

## Results

Decision: typed `ok`, `hold` and `refuse` results, with fixed reason codes rather than provider messages or stderr. A hold indicates whether an effect may have happened. The host does not persist facts or make rollout decisions; the launch PR records observations, actions, holds and calls for a person. A timeout after an effect is unknown and is reconciled by an observation before any retry.

## Independence

Decision: specify the five contracts in this base. Each subsequent capability PR owns its fake, disk provider, local service mock and capability suite on the same base, without depending on another capability PR.
