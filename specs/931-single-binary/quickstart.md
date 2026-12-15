# Verifying the single binary

1. With Bun 1.4.5, build both platforms with `scripts/release-build.ts`,
   `scripts/release-manifest.ts` and `scripts/release-archive.ts`, using the same
   commit and timestamp as metadata for the comparison. Record byte counts for
   the `.tar.gz` and the decompressed tar stream.
2. Run `bun run check`. On a supported host with Docker and the pinned Runner
   image, run `bun run test:integration apps/cli/test/integration/installed-release.test.ts`.
3. Run the publication gate's `release-upgrade-proof.ts` with separately
   generated baseline and candidate bundle directories and the baseline example
   workspace, as in `.github/workflows/release.yml`. It must migrate the
   disposable installation through its installed CLI and pass account sign-in.
4. In a disposable copy, make the `db-prepare` launcher exit with status 1.
   Repackage it with matching digests. The upgrade proof must fail with
   `restored: database migration failed`, and the previous release must still
   accept the account and retain its service settings. Change the candidate's
   dashboard bind to `0.0.0.0` and verify the compiled service test fails on the
   address. Restore both behaviors before final checks.
