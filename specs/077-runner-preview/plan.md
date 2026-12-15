# Implementation Plan: Runner session previews

**Git Branch**: `077-runner-preview` | **Feature Directory**: `specs/077-runner-preview` | **Date**: 2026-12-15 | **Spec**: [spec.md](spec.md)

## Summary

Carry the execution step's optional port list unchanged through the Orchestrator's stored run and the shared `session.run` work payload. The Runner validates the opt-in and produces the bindings as part of its container specification. The Docker adapter binds per-run ports and hands their URLs to the entrypoint before OpenCode starts.

## Technical Context

- **Stack**: TypeScript, Bun, Zod, PostgreSQL work and run state, Docker. No new dependency or database migration.
- **Compatibility**: Absent fields keep old workspace definitions, run state and requests valid. Preview-free startup retains the existing Docker invocation. Preview requires a LAN address owned by the Docker host and an image with the commands in [the contract](contracts/session-preview.md).
- **Scope**: Runner owns preview validation against host configuration, exposure, URL injection and cleanup. Orchestrator owns workspace parsing, preserving the declared ports in the execution snapshot and forwarding them. The contracts package owns the shared schema. Studio needs no change.
- **Critical invariants**: For CI-001, break the reserved-port validation and the Docker bind address separately and observe the boundary and binding tests fail. For CI-002, omit removal in the real HTTP test's exercised cleanup path and observe that the URL still responds; restore normal cleanup before delivery.

## Constitution Check

The gates pass before research and after design:

- **I–III**: No fixed company flow, new approval path or effect before the existing approved execution dispatch. The declaration travels in the execution snapshot and recorded work item.
- **IV**: Test successful mapping and HTTP response, disabled and invalid declarations, a failed handoff and removal. Never accept an unknown or wrong mapping.
- **V**: No change to deployment, production effects or rollout; the preview uses a temporary LAN binding.
- **VI**: Only an explicitly opted-in port can be exposed; control stays on loopback, existing container controls are retained, and real bindings and access are checked. This does not implement the separate egress isolation work.
- **VII**: The public contract is browser-agnostic and independent of provider; the disposable browser pool is a test client.
- **VIII**: Label the Docker integration and the disposable acceptance proof separately. No production or live model test.
- **IX**: Extend two existing boundaries and Docker session startup; no new port or service.

## Project Structure

- **Runner**: `src/domain/{config,request,container-spec}.ts` validate the host and request and build the preview effect as data; `src/app/run-step.ts` passes it through the existing Containers port. `src/adapters/docker-containers.ts` owns Docker calls and preserves the original image entrypoint and session arguments. `src/testing/containers.{fake,contract}.ts` and both `test/containers.contract.test.ts` entry points cover the changed behavior; the adapter integration also makes real HTTP requests. Fast domain and run-step tests cover refusal and failed-start cleanup.
- **Orchestrator**: `src/domain/{workspace,request}.ts` validates and forwards the declaration; `src/adapters/postgres-orchestrator-store.ts` reads it in stored execution snapshots. Exercise the YAML-to-request path and extend the existing OrchestratorStore contract suite and its two test entry points.
- **Contracts**: `packages/contracts/src/domain/runner/step-request.ts` defines the shared field, `src/domain/types/session-run.ts` includes it in the optional pre-release v1 payload, and `schemas/` is regenerated. Validate queue and local request boundaries.
- **Docs**: Runner and Orchestrator architecture, Build status, the existing Orchestrator workspace and session contracts, and the test-devices skill in the separate workspace PR.

## Phase 0: Research

See [research.md](research.md). Docker-assigned bindings and an in-container startup handoff preserve both atomic port allocation and the image's existing entrypoint.

## Phase 1: Design and contracts

See [data-model.md](data-model.md), [session preview contract](contracts/session-preview.md) and [quickstart.md](quickstart.md).

## Complexity Tracking

None. The adapter must wait for Docker's mapping before it can give the original image process its environment; the short startup handoff is used only when preview ports are present.
