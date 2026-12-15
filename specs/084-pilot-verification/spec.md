# Feature Specification: Close Pilot verification gaps

**Feature directory**: `specs/084-pilot-verification`\
**Status**: Implemented

## User Scenarios & Testing

1. An operator can prepare the example workspace with disk simulations for deploy, flags, experiments, metrics and alerts. A rollout whose flag and metrics are present clears the Orchestrator's resource check before merge.
2. A product person can inspect a mockup produced for a UI change in the example flow. A person can also fill the required field in a separate example form with no skills and approve it directly.
3. An engineer runs `bun run launch:simulation` and sees facts from three managed launches based on the `rollout.json` that people approved in Studio. Healthy evidence leads to a comparison and an authorized promotion, a treatment protection breach disables exposure and ends the experiment, and missing protection evidence holds for a person without promoting.
4. Tests exercise the Studio Web preview after its HTML has loaded, including version-specific pins on the current and historical version. A test renders and clicks **Resolved** for a stopped execution, checks the note and execution identity reach the API, and checks the confirmation.

## Requirements

- **FR-001**: The example registry and workspace load using the existing loaders after the documented local preparation. An unprepared copy fails the plugin validation before starting; missing or stale resource evidence continues to block merge. Preparation keeps simulator state outside the workspace and uses only local packages and synthetic data.
- **FR-002**: The example mockup points to one HTML file in its own version; both the first and revision rounds can produce it. The form example preserves the existing flows.
- **FR-003**: The simulation uses the Orchestrator's managed admission and observation path, asserts each outcome and prints the persisted launch facts in order. Output labels the approvals from scripted accounts and provider evidence as simulated.
- **FR-004**: Studio Web proof exercises the actual controls and adapter contract using recorded responses. It distinguishes evidence of a working control from a full stopped-execution journey.
- **FR-005**: Build status, Releases and the December Pilot post use consistent language for mockups, form approvals and launch protection. Add the independent December 15 `test:pilot` verification on `7faa5e0` to the dated post: 77 passed and none skipped.

## Out of Scope

- Real launch providers, deployment or workspace changes to Quatilo Prod or a pilot company's installation.
- Changes to production approval, launch logic, or release publication and upgrade behavior.
- A full stopped-execution Pilot journey or a guarantee that every published version upgrades from the previous release.

## Deployment Context

The example is prepared by an operator for local use. The command and automated tests use disposable databases, workspaces, repositories, synthetic evidence and a local code-host stand-in. Studio Web remains a client of Studio's public API.

## Critical Invariants

None added. Existing approval and protection invariants are exercised through the managed simulation; no production decision logic changes.

## Success Criteria

- **SC-001**: The prepared example passes the loaders, all five providers load and fresh flag and metric resources are confirmed. Missing or stale evidence is not confirmed. Studio rejects approval of the example form until its required input is saved, then finishes the step without a session.
- **SC-002**: The command passes three scenarios and prints the persisted admission and protection facts for each, the comparison and confirmed promotion for healthy evidence, confirmed disable and experiment end for a breach, and a hold with no comparison or promotion for missing evidence.
- **SC-003**: Studio Web tests fail if loaded pins leak across versions or the Resolved action stops sending the correct request or showing the confirmation.
- **SC-004**: Synthetic checks, focused integration, and visual review of the changed public pages pass.
