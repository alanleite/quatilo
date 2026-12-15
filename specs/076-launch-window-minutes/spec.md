# Feature Specification: Launch windows in minutes

**Status**: Implemented

## User scenario

An operator can approve a short observation window for a sandbox launch. The launch runs on the normal clock and checks on its approved schedule. A person sees an A/B comparison only after the minimum window and its final protection check finish.

## Requirements

- FR-001: A new rollout may declare both the minimum window and the protection interval as positive whole minutes. Existing rollouts using days and hours remain valid with the same meaning, including stored launches. Mixed or ambiguous schedule fields are invalid.
- FR-002: The controller schedules protection checks using the approved units. The minimum window starts at confirmed exposure and ends with one scheduled protection check, even if the interval is longer than the window or divides it exactly. A failed final check cannot authorize comparison.
- FR-003: The Studio approval boundary validates schedules through the same rollout contract as the Orchestrator. An invalid schedule cannot authorize rollout operations.

## Out of Scope

Alternate or override clocks, changing the schedule of an already approved rollout, and changes to comparison, approval, providers or protection rules.

## Deployment Context

The ordinary controller uses its real clock. Automated tests verify the schedule with injected test time and disposable providers. The Quatilo Prod demo uses the accepted short schedule with disk-simulated launch providers.

## Critical Invariants

- CI-001: Minutes cannot be treated as hours or days, and a protection interval that does not divide the window cannot delay the final check.
- CI-002: Stored and approved legacy rollouts retain their schedule and identity.

## Success Criteria

An approved 10-minute launch with a 3-minute interval checks after minutes 3, 6, 9 and 10, and only then offers a comparison decision. A rollout in the existing days/hours form still uses its original schedule.
