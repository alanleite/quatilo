# Quickstart: archive an artifact

1. Start Quatilo with `bun run quatilo up` and sign in to the web app.
2. Open an artifact with no flow run going and choose "Archive". It leaves the artifacts list.
3. At the end of the artifacts list, choose "Archived artifacts": the artifact shows there with who archived it and when.
4. Open it: the "Archived" banner shows, and no flow is offered. Choose "Unarchive" and it is back in the list.
5. On an artifact with a flow run going, "Archive" is held and says it can be archived once the flow run finishes.

Through the API, with a token:

```sh
curl -X POST "$STUDIO/artifacts/$ARTIFACT/archive" -H "authorization: Bearer $TOKEN"
curl "$STUDIO/artifacts?archived=true" -H "authorization: Bearer $TOKEN"
curl -X POST "$STUDIO/artifacts/$ARTIFACT/unarchive" -H "authorization: Bearer $TOKEN"
```

Each POST answers 204, or 409 `flow-run-going`, `artifact-archived` or `artifact-not-archived`.

The tests:

```sh
bun test packages/contracts/test/archive.test.ts \
  apps/studio/test/domain/archive.test.ts apps/studio/test/app/artifact-archive.test.ts \
  apps/studio-web/test/domain apps/studio-web/test/integration/page.test.tsx
```

The race between an archive and a start in `apps/studio/test/integration/concurrency.test.ts`, and the store contract on PostgreSQL, need PostgreSQL.
