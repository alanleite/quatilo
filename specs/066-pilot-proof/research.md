# Research: Pilot proof

## Decision: compose existing isolated integration tests

The repository already runs the CLI and real components on disposable PostgreSQL, and real session containers against a scripted provider. The Orchestrator journey uses a stand-in code host and may play the Runner; the Runner's own tests use real containers and local bare repositories. A single test that replaces these established fixtures would duplicate infrastructure without proving the remote provider. Select and strengthen these journeys, documenting their boundaries.

## Decision: record historical observation separately

The pre-existing Prod backup and GitHub records are read-only evidence of past behavior, not part of the disposable test and not a substitute for a sandboxed live provider test.

## Decision: leave separate work pending

The workspace hard-link and symlink alias fix in PR #102 and stopped-execution resolution are separate changes. Test the available behavior and name the missing pieces without claiming completion until their changes are on the base.
