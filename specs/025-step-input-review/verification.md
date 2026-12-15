# Verification evidence

## Invariant mutation checks

- CI-001: Temporarily disabled the server's input approval refusal in
  `apps/studio/src/domain/decisions.ts` and ran
  `bun run test apps/studio/test/app/steps.test.ts`. The two gate tests failed:
  approval returned HTTP 201 rather than a refusal. Restored the gate.
- CI-002: Temporarily made the rule in `apps/studio/src/domain/rule.ts` always
  met and ran the same test. Eleven tests failed, including the role and
  minimum-person test, where one approval finished the step. Restored the rule.

## Paid example cycle

With `RUNNER_TEST_GO_MODEL=openrouter/z-ai/glm-5.3-flash`, the Studio E2E
passed eight tests with 17 counted paid requests and none uncounted. It
exercised real Runner rounds; its assertions cover structure, not the
semantic quality of the model's writing. One round took about 220 seconds.

## Visual evidence

Pool captures, kept outside the repository, show
the input and read-only states rendered from app fixtures, and site pages.
The app captures are static renders, not a browser-to-Studio flow.

## Code review, round 1

Sol and Sonnet reviewed the branch in parallel, starting at 15:54 UTC on
2026-12-09. Neither reported a blocker or high finding.

- Sol, medium: later empty snapshots can obscure previously consolidated
  answers. The shared round text and five affected skills now preserve
  consolidated fields and use each person's latest snapshot per version.
  Instruction tests cover the wording; they do not prove model behavior.
- Sonnet, medium: the product workspace page did not say every step requires
  a revision skill. The page now says so and was captured and reviewed again.
- Sonnet, low: the no-skill refusal told people to approve. Its message now
  identifies the missing skill.
- Sonnet, low: negative field-validation cases were already present in
  `apps/studio/test/domain/fields.test.ts`, including a changed `readOnly`
  and a required read-only field without a value.
- Sonnet, low: the finished-step render already asserts approved content in
  `apps/studio-web/test/integration/page.test.tsx`.
- Sonnet, low: the Runner test adjustment is retained because the full check
  exposed a race: `run.finished` is emitted after the result is recorded. The
  focused test passed after waiting for that fact, without a model call.
