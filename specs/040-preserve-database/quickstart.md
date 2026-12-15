# Quickstart

Run `bun run check` and `bun run test:integration` with Docker and the pinned
Runner image. Tests use disposable PostgreSQL and scripted model responses only.

The integration suite proves V0 initialization and version record, restart hash
preservation, unknown-schema refusal and unchanged roles, transactional failure,
ordered migration history and concurrent preparation. The deterministic check is
tested with planted destructive statements.

The safety check's test writes a temporary product file containing `DROP SCHEMA`
and verifies that the check flags it; it also verifies a test-helper import is
rejected and a harmless file is accepted.

The six changed site pages were captured and visually reviewed from static
standalone HTML generated from the VitePress build, with CSS and Latin fonts
embedded and theme JavaScript omitted. Captures are in `.openchamber/screenshots/`.
