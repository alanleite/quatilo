# Verification: Archive safety

1. On a disposable PostgreSQL cluster, prepare an empty installation and verify that the first post-V0 migration is recorded and the changed archive constraint behaves as specified.
2. On another disposable cluster, prepare V0, insert representative existing artifact, flow, version, fact and queue data, and record canonical hashes. Start the new version through `quatilo up`; check migration history, compare hashes and exercise archive and unarchive.
3. Run the PostgreSQL race matrix in [the concurrency contract](contracts/concurrency.md), forcing both relevant transaction orders. Verify state, facts and work; demonstrate the critical tests fail when the guard is deliberately broken.
4. Test the web action through success, refusal and a rejected request, observing that it becomes usable again. Capture and review the changed web and site pages in the disposable browser.
5. Run `bun run check` and `bun run test:integration` with no real model or provider tokens, run `/speckit.converge`, and complete the prescribed review before opening a pull request. Include summarized checks and the migration and race evidence in the pull request.
