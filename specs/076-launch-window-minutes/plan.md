# Implementation Plan: Launch windows in minutes

Add a second strict scheduling form to the existing version-one rollout contract. Require the complete pair `minimumWindowMinutes` and `checkEveryMinutes`, or the existing `minimumWindowDays` and `checkEveryHours`. Preserve the original approved bytes and stored policy shape. Use common duration arithmetic at the controller's current scheduling call sites and keep the same final-window boundary rule.

The Orchestrator loads admitted launches through its existing stored document parser and derives their schedule from their original policy. Keep duration arithmetic in its pure domain. A legacy launch resumes with the same next check and window.

Studio continues parsing the shared contract; no API route, database schema, provider, or runtime clock changes. Test both forms, rejection of partial and mixed schedules, and the actual observation path through the end of a short window.

The change preserves the approved-evidence boundary and uses existing ports, test clocks, and provider fixtures. It introduces no constitution exception or new cross-cutting technology.
