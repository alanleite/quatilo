# Feature Specification: Studio API guide

**Feature Directory**: `specs/095-studio-api-guide`

**Created**: 2026-12-15

**Status**: Implemented

**Input**: The maintainer's distribution decision 5 of 2026-12-15: a "Build your
own app" guide with an OpenAPI document of the Studio API, token login,
same-origin proxy, streams and mockup security.

## Clarifications

### Session 2026-12-15

Delegated mode: no person answers this session, so each question takes its
recommended answer, as the coordinating session's briefing allows. The
maintainer may still revisit any of them.

- Q: Who owns the machine-readable contract? → A: Studio, as one document kept
  with its code, which the docs site offers for download; there is one source.
- Q: What is "the route list from Studio's code"? → A: The list Studio itself
  serves from, so a route cannot be served without being on it.
- Q: How far are shapes checked? → A: Every answer Studio's own API tests
  receive is checked against the document for its route and status, and every
  JSON request those tests send that Studio accepts against its request body.
  Streams and files are checked for status and content type only.
- Q: Which error codes does the document list? → A: Every code an HTTP answer can
  carry, but not the four codes only the account commands give
  (`account-exists`, `unknown-account`, `invalid-password`, `not-a-member`).
- Q: Do unversioned paths move under `/v1`, or does Studio gain CORS? → A: No.
  Both are design changes, recorded as follow-ups.
- Q: Do the open questions on the API's bodies in Architecture close? → A: No.
  The document describes the bodies the server answers today; the final
  bodies stay the maintainer's open question, and Build status says what the
  document holds.

## User Scenarios & Testing

1. **A company developer builds a client from the contract.** They download the
   OpenAPI document from the docs site and see every operation Studio serves:
   method, path, whether a token is needed, request and response bodies, the
   error envelope `{error:{code,message,problems?}}` with each code and status,
   and which operations stream server-sent events. A test fails when Studio
   serves a route the document lacks or the document lists one Studio does not
   serve.
2. **A developer reads the guide.** In Architecture, "Build your own app"
   teaches signing in and out with a token, expiry and revocation, handling an
   expired session, where to keep the token and encryption outside the local
   machine; the same-origin proxy, with the Studio web app's proxy as the
   reference; reading the three streams with the token, reconnecting and
   resuming; writes naming the version and the server deciding the actions;
   components and the catalog; the mockup component's isolation; files; the
   navigation file; and copying the Studio web app from the source of the same
   release. The guide is linked from the sidebar and from Studio's page, and
   links rather than repeats what another page holds.
3. **Behavior stays.** Every existing Studio test passes unchanged, and Studio
   answers every request with the same status and operation as before.

## Requirements

- **FR-001** Studio owns one OpenAPI 3.1 document that lists every route it
  serves, with method, path parameters, query parameters, authentication,
  request body, each success response body or content type, and error
  responses using one error schema.
- **FR-002** Studio serves only routes on its route list, and a synthetic test
  compares that list with the document both ways.
- **FR-003** Studio's API tests check each answer they receive, and each
  accepted JSON request they send, against the document: the status must be
  one the route documents, and an undocumented property in a documented object
  fails. This is also how each route's error responses are checked.
- **FR-004** The document's error codes and their statuses equal those Studio
  answers over HTTP, checked by a test.
- **FR-005** The docs site serves the document for download.
- **FR-006** The guide covers the topics of scenario 2, each statement read in
  Studio's or the Studio web app's code or marked unverified.
- **FR-007** No API behavior changes; no route moves under `/v1`; no CORS.
- **FR-008** Build status, Decisions, Studio's page, the sidebar and the app
  instructions are updated.

## Success Criteria

- **SC-001** Removing a route from the document, or adding one Studio does not
  serve, makes the synthetic route test fail; restoring it passes.
- **SC-002** Changing a documented response so an answer no longer matches, or
  dropping a property Studio answers, makes the tests fail.
- **SC-003** For a corpus of requests over every route and malformed variants,
  Studio gives the same result as before the change (shown once, evidence in
  the pull request), and a committed test keeps each route's matching rules.
- **SC-004** `bun run check` passes and the built site holds the document.

## Critical Invariants

- The document and Studio's served routes cannot drift apart silently (FR-002).
- Studio keeps every answer it gave before (FR-007).

## Deployment Context

Studio listens on `127.0.0.1`; clients reach it through a proxy such as the
Studio web app's server. The docs site is static.

## Out of Scope

Turning the Studio web app off, API changes (unifying routes under `/v1`, CORS),
generating the document from code, a client SDK, and documenting the account
commands or vault administration, which have no HTTP routes yet.

## Assumptions

- The document describes the routes as served on `main` at this branch's base;
  descriptions, not the server, give limits such as the seven-day token.
- The Studio web app's source at a release's commit is the copy the guide
  points to; no new release asset or command is added here.
- Spec 007's Markdown API contract is not edited here, because another session
  curates the existing specs; Studio's instructions name the document as the
  current contract instead.
