# Quickstart: Demonstrate the comparison

The disposable integration harness for [spec 071](../071-durable-launch/quickstart.md) starts the same Studio and Orchestrator entry points this feature uses. Run it from the feature worktree:

```bash
bun run test:integration apps/orchestrator/test/integration/orchestrator.e2e.test.ts
```

Exercise a healthy comparison and an incomplete result. For a healthy result, verify the fixed split and the two groups' evidence, submit an eligible promotion through Studio, interrupt and recover its confirmation, and verify the ordered effects. For an incomplete or superseded comparison, verify the hold, refusal of promotion and the still-available disable action. Inspect the decision and its outcome in Studio Web using synthetic responses in the disposable browsers.
