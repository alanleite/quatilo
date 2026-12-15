# Check evidence

2026-12-09: `RUNNER_TEST_GO_MODEL=openrouter/z-ai/glm-5.3-flash RUNNER_TEST_AI_CREDENTIALS=<credentials-folder> bun run check` passed: 3,018 tests across 242 files, zero failures, 279.3 seconds of 480; 62 paid requests counted and two uncounted (`memory`, `killed`). Lint reported the existing `apps/studio-web/src/domain/artifact-events.ts` warning. Docs build passed.

Two earlier full checks failed when the AI returned an editable field in the bet evidence consolidation; dependent tests timed out. The feature does not alter that workspace, its fields or its no-code round request. The passing run listed all five consolidated fields as read-only. The failed field's details were not retained, so model variability is plausible, not proven. The test now reports the field names and access and fails immediately when a prerequisite step did not finish, instead of waiting for an impossible next step.

After review fixes, a further check failed in 309.5 seconds with 3,018 passing and 3 failing. The new diagnostic recorded five declared fields read-only and an additional AI-created input `what-buyers-said` as editable. This demonstrates the model produced the input; the change still does not affect the example's no-code request. The queue and Git contract review fixes passed their focused tests.

The final check after review fixes passed: 3,021 tests across 242 files, zero failures, 220.1 seconds of 480; 57 paid requests counted and two uncounted. One intervening run failed when AI added an input in `idea.register`. These failures expose variability in the paid Studio end-to-end test; no assertion was weakened.
