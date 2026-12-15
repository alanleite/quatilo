# Plan

Keep the existing upgrade use case and release staging port. Parse the optional
directory in the CLI domain and select the filesystem adapter in CLI composition.
Reuse bounded regular-file reads, platform manifest selection and the existing
verifier and stager. Run the shared release-source contract against the new
adapter and cover invalid flags in the fast suite.

Exercise the compiled CLI against disposable services and PostgreSQL using its
existing installed-release fixture. Without usable GitHub credentials, refuse
a missing manifest or altered archive, migrate while preserving login, and
recover after a failed migration. The filesystem contract tests cover malformed
metadata, the wrong archive, non-regular files and missing evidence when the
existing verifier is configured. The tests make no GitHub or paid model calls.

Update Distribution and Build status with the operator workflow. Do not change
the merge gate.

## Constitution Check

The CLI owns release retrieval and the upgrade decision; the database preparer
still owns schema changes. No new cross-cutting technology, configuration or port
is needed. Deterministic failure tests establish that missing or invalid input
does not reach service or database effects. No exceptions.
