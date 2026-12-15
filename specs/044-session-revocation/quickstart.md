# Validation: Session revocation

Run `bun run check` and `bun run test:integration`. Use the synthetic stream
tests to open each stream, invalidate its token through each supported route,
check closure without subsequent signals and assert a 401 on the next
request. The same tests exercise valid sessions. Run the invariant tests with
the guarded behavior temporarily broken, record their failures, then restore.

Mutation evidence: removing the updates loop's validity checks made
`updates closes without a new message after logout` fail because it received
a message instead of closure. Removing `endSession` from sign-out made
`signing out ends the current token and rejects it afterwards` fail because
the next request returned 200 instead of 401. Both behaviors were restored.
