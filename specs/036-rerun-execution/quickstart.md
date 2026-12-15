# Quickstart: run an execution again from scratch

1. Start Quatilo with `bun run quatilo up` on a workspace whose execution names its roles under `restart`, such as `examples/workspace`'s `implement` with `restart: { roles: [engineering] }`.
2. As a person holding `engineering`, approve a `change` and let its execution run end, finished or cancelled, for example by a session that needs an input.
3. Open the artifact in the web app. Under "Execution runs", the ended run shows "Rodar de novo"; a person without the role sees why instead, and a run that is going shows nothing.
4. Choose "Rodar de novo", keep "do zero" ("continuar" shows as not available yet), write a note and confirm.
5. The artifact's activity shows the request with who asked, then a new execution run with a different id. Its first session prepares the branch from the base and receives the note; the earlier run keeps its record.

Through the API, with a token:

```sh
curl -X POST "$STUDIO/artifacts/$ARTIFACT/execution-runs/$RUN/restart" \
  -H "authorization: Bearer $TOKEN" -H "content-type: application/json" \
  -d '{"mode":"from-scratch","note":"Use the v2 endpoint."}'
```

It answers 202, or 403 `role-required`, 409 `execution-run-going` or 409 `restart-mode-unavailable`.

The tests:

```sh
bun test packages/contracts/test/restart.test.ts \
  apps/orchestrator/test/app/restart.test.ts apps/orchestrator/test/domain/restart.test.ts \
  apps/studio/test/app/restart.test.ts apps/studio/test/domain/restart.test.ts \
  apps/studio-web/test/domain/cycle.test.ts apps/studio-web/test/integration/page.test.tsx
```

The end-to-end case in `apps/orchestrator/test/integration/orchestrator.e2e.test.ts` needs PostgreSQL.
