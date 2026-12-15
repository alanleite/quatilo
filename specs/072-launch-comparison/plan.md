# Implementation Plan: Launch A/B comparison

## Summary

Extend the fixed-split managed launch from [spec 071](../071-durable-launch/spec.md). Read the approved minimum-window product result alongside the final protection check and subsequent eligible rechecks. Publish the outcome and decision criteria in Studio. A current authorized decision can promote or disable; the Orchestrator owns the effects and reconciliation.

## Technical Context

Use the existing capability plugin port, durable launch projection, PostgreSQL fact log and Studio decision route. Add the [experiments read operation](contracts/comparison.md#product-evidence) in the current contract version. Validate both readings using the same freshness, sample and anomaly requirements as protection evidence. Add an operation-specific comparison fact and view; add a promotion action, progress and effect variants to the existing launch contracts. Stored launch documents without the new state remain readable; terminal promotion releases ownership and archive eligibility.

Run the protection check first. A complete valid result can open a decision against that result. Preserve its identity while the same evidence remains actionable; a hold or invalid recheck replaces or clears the request. Before issuing an accepted promotion, read the approved window again and compare the evidence with the person-reviewed result. When protection is due, resolve it before promoting. Provider calls remain outside transactions, and the decision, effect intents, confirmations and terminal state are recorded under the existing controller lock. Derive operation IDs from the launch and effect. An unsettled exposure-enabling operation, including promotion, must be observed before a protective flag-off. Maintain protection as the [comparison contract](contracts/comparison.md#promotion-request) specifies.

## Constitution Check

- I–III: Companies select the policy and roles; the frozen approved window and human decision are the only basis for a promotion.
- IV–V: Invalid results hold. Service and group checks retain their existing semantics, and no new state releases ownership while provider effects are uncertain.
- VI–VIII: A plugin supplies evidence, not decisions; Studio exposes allowlisted facts and no credentials. Integrated and simulated parts are explicitly distinguished.
- IX: One additive provider read and extensions to the existing controller, facts and screen; no new service, statistical engine, storage technology or client port.

## Project Structure

- `packages/contracts`: additive experiments result operation, comparison fact and launch decision/effect shapes; regenerate exported schemas.
- `apps/orchestrator`: matching capability response checks, pure launch decisions and existing watcher; extend fake and disposable provider fixtures.
- `apps/studio`: comparison detail, current-request promotion validation, pending projection and archive behavior.
- `apps/studio-web`: comparison presentation and current decision in the launch screen, including authorized and unavailable states.
- `docs` and relevant existing contracts: link behavior where its owning component is described; Build status records the simulated delivery.

## Complexity Tracking

No added cross-cutting technology or exception. The option to promote needs additional durable state because a confirmed experiment end and a confirmed exposure change can arrive separately, or after a restart. Do not introduce another work scheduler or duplicate the provider or Studio role boundaries.
