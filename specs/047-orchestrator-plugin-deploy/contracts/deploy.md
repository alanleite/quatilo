# Deploy capability contract

The foundation contract in `specs/045-orchestrator-plugins-base/contracts/capabilities.md` is authoritative for the wire envelope and fields. This capability adds behavior, not a new wire version:

- `deploy` and `rollback` take service, environment, target version and operation identifier.
- `observe` takes those same identity fields and never creates an action.
- An existing identical action is returned without another simulated effect; a conflicting identifier is refused without mutation.
- A conflict is reported as a provider failure. Since dispatch already occurred, the host conservatively holds with `effectMayHaveHappened: true`, even though the conflicting request changed nothing.
- Unknown or mismatched observations do not report success; an unavailable/corrupt store fails closed.
- A rollback targets the requested version, not an inferred predecessor.
- The observation timestamp is the provider's clock at the time of that observation, not the original action time. Provider logic receives a clock; the installed entry supplies a real clock, while tests inject a deterministic one. The host independently validates freshness using caller time.
- All three simulations run the same suite plus the foundation generic conformance kit.

If the base contract cannot express a safe conflict refusal, use its existing safe failure path rather than inventing an incompatible success response; raise the incompatibility to the base owner.
