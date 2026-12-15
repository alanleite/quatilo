# Artifact review

One parallel review on 2026-12-09 used `openai/gpt-6.1-sol` and
`claude-agent/sonnet`. Both found ambiguous credential ownership and missing
handling of pending calls. Sonnet also found unclear connection retries, reuse
across fallback, and model-to-integration mapping. The lead approved the
corrected design: the image reads a mounted credential; preparation connects
`claude-agent` by provider ID, retries until connected, reuses that connection,
and bounds and cancels calls. The real adapter remains unproven by a new
integration test at the maintainer's request.

The port's existing shared suite remains unchanged. Additional fast tests cover
the new fake behavior and the Runner's preparation; they do not prove the HTTP
adapter. The plan and tasks were corrected to distinguish this limitation.

## Code review

One parallel review used Sol and Sonnet. Both found that the unreachable grace
incorrectly shortened the model discovery deadline; Sol also found that the
container's exit and out-of-memory state were not checked during discovery.
The fixes use the run deadline and check the container on every poll; fast tests
cover delayed discovery, container exit, out-of-memory, and fallback failure and
interruption. A refused fallback retains `integration-unavailable`, as a test
confirms. A 404 before the integration is registered is retried; a 409 has
unknown outcome without evidence of its meaning. An unknown
connection outcome is not retried blindly: the Runner waits for model discovery instead. Reconnection after a container
restart is inapplicable because a run never restarts its session container.
The diagnostic enum changes in place under the pre-release policy in Decisions.
