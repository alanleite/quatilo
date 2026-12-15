# Validation

1. Run the synthetic gate in an isolated Linux environment with no network and
   no Docker socket. Record duration and test/file counts.
2. Run the integration command once with Docker and its pinned session image.
   Record duration and test/file counts.
3. Plant each critical invariant violation and verify the corresponding test
   fails; restore the behavior and rerun the tests.
4. Review screenshots of each affected site page, run `bun run check`, and run
   the required post-converge review before seeking maintainer approval.
