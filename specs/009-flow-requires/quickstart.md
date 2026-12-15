# Quickstart: A flow requires other flows

## Fast and integration checks

```sh
bun run db:up
export DATABASE_URL=...   # as in .env.example
bun test apps/studio/test/domain apps/studio/test/app apps/studio/test/example-workspace.test.ts
bun test apps/studio-web/test
bun run check
```

Expected: loading refuses unknown ids, cycles and requirements on refused flows; starting refuses a flow with requirements on a new artifact and on one where the required flow has not finished; an artifact's `startable` agrees with the start for every flow.

## In a browser

1. Start Studio and the web app against the development database with the `StudioApi` contract suite's workspace: form steps only, two flows without requirements and one that requires the first.
2. Sign in. "Start a flow on a new artifact" offers only the two flows without requirements and says the other starts on an artifact.
3. Start the flow that is not required and open its artifact: every flow is shown as not startable because a flow run is going. Finish it: the artifact lists it as finished, it is shown as already run, and the flow with the requirement is shown as waiting for the required flow, by name.
4. On a new artifact, start and finish the required flow: the flow that requires it starts there.
5. Capture each screen at 1440 and 390 px in the disposable browsers.
