# Validation: Synthetic test harness

Prerequisites: Bun, Docker, Git and the locally built test image; no AI provider credentials. Never run the pre-change full check or any real-model test for this feature.

1. Run the focused provider and networking tests with `bun run test <path>` after the synthetic image and isolation guard exist. Confirm an unknown script, forbidden external provider and failed network isolation each fail.
2. Run the Runner adapter contract and end-to-end suites, then Studio's end-to-end suite with `bun run test <path>`. Confirm real Docker containers, local Git, PostgreSQL and in-container access probe results.
3. Remove all real provider credentials, use only sentinel values and unreachable or loopback probe targets, then break the provider/network guard and protected mount one at a time; never disable provider and network guards together or contact a real provider. Run the targeted invariant test and record each expected failure. Restore the guard and mount and rerun successfully.
4. Run `bun run check` without provider credentials. Record the summarized results and elapsed time. Review screenshots of every changed site page, as `AGENTS.md` requires.

The scripted provider establishes the behavior of Quatilo and pinned OpenCode with scripted responses; it does not establish live provider compatibility or model quality.

## Invariant mutation evidence

On 2026-12-10, all mutations used fake credentials and local or unreachable
targets; no real model or provider was contacted. Each change was restored:

- CI-001: removing the test wrapper's `--network` argument made
  `docker-args.test.ts` fail because the internal network was missing; after
  restoration it passed 3 tests.
- CI-001: removing the scripted model allowlist made
  `scripted-provider.test.ts` accept an unknown model and fail; after
  restoration it passed the 12 tests present at that time.
- CI-001: passing a fake host credential into the container made
  `synthetic-docker.test.ts` fail its sentinel check; after restoration the
  test passed, including real OpenCode, a tool call and the blocked-egress
  probe.
- CI-002: changing the Runner's repository mount to writable made the real
  `run-as-user.test.ts` write succeed when it should fail; after restoration
  it passed. The failing run's cleanup check also reported its leftover test
  folder, then removed it.

## Full check

The post-convergence synthetic `bun run check` passed on 2026-12-10 before
sync: 3,045 tests across 248 files, zero failures, in 200.4 seconds of the
480-second budget. The changed Status page was visually reviewed in the
disposable browser. The full check must be repeated after syncing and again
immediately before merge.
