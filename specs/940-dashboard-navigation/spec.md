# Feature Specification: Dashboard views, tables and readable events

**Feature Directory**: `specs/940-dashboard-navigation`

**Created**: 2026-12-15

**Status**: Implemented; the pull request waits for the maintainer's review

**Input**: User description (translated from Portuguese and condensed): "Polish the dashboard and keep its look. It is a local command-line tool, like Prisma Studio: someone starts it, looks and closes it; no login, it stays on loopback. Audit what it shows against what entered in the last days and add what is missing (artifact library, mockups and comments, stopped executions and Resolved, launches, plugins and capabilities); follow the distribution (installed version, applied migrations, upgrades, service health); quality: clear navigation, filters, search, readable details of each event, in the current style. Read only on the database. Small pull requests."

This is the first of those pull requests: the navigation every later view joins, a view of any table of the schema, and readable events. Later specs add the artifact, launch and installation views.

## Clarifications

Delegated mode, no person to ask; each choice below is the smallest that meets the input and is stated so the maintainer can change it.

- Q: How does a person move between views? → A: Tabs under the header, one per view, kept in the address (`#/runs`, `#/tables/<table>`), so a link or a reload opens the same view; keys `1` and `2` switch tabs.
- Q: "Like Prisma Studio": which part? → A: Its core, a read-only browser of any table: the list of the schema's tables with their rows and size, and a page of one table's newest rows, searched and paged, each row opening as a readable record. It covers every table a spec adds before a purpose-built view exists.
- Q: Readable details? → A: An event opens as its envelope in labelled fields and its payload as keys and values, lists in order, times in the page's words and content hashes as buttons that open the content; a switch shows the JSON and a button copies it.
- Q: Filters and search on events? → A: Chips by producer and a select by type, over the facts the board holds, combined with the timeline's filters.

## User Scenarios & Testing *(mandatory)*

The person is whoever builds or operates Quatilo and opens the dashboard on their machine.

### User Story 1 - Move between views (Priority: P1)

A person sees tabs under the header, Runs and Tables, picks one, and the page shows that view; the address names it, so a reload or a shared link opens the same view.

**Independent Test**: Open `#/tables/facts` directly; the Tables view shows the facts table; press `1` and the Runs view returns.

**Acceptance Scenarios**:

1. **Given** the page at `#/runs` or with no hash, **Then** the Runs view (tiles, timeline, events, queue, loose contents) shows as before.
2. **Given** `#/tables/<table>`, **Then** the Tables view shows with that table chosen.

### User Story 2 - Browse any table (Priority: P1)

A person opens Tables, sees every table of the schema with its rows counted, picks one and reads its newest rows, searches them by words and pages through them; a row opens as a readable record.

**Independent Test**: The `DevDatabase` contract on the fake and on PostgreSQL lists the seeded tables with their counts and reads a page of rows ordered, searched and paged; domain tests cover the query, the order and masking.

**Acceptance Scenarios**:

1. **Given** the schema, **Then** the list shows every table by name with its rows and its size on disk; a table whose rows cannot be counted, such as one the session may not read, shows its problem instead of a count.
2. **Given** a table with an identity column, such as `facts` or `work_items`, **Then** its rows show newest first by that column; else by the first column that says when a row was written; else by its primary key; the page says which, and the primary key breaks ties so a row keeps its place across pages.
3. **Given** a search, **Then** only rows with those words in a plain column show, never in a binary or JSON column or one masked by name, the wildcards taken literally; a table with no such column matches nothing.
4. **Given** a binary column, such as `contents.bytes`, **Then** it shows its size, never its bytes.
5. **Given** a column whose name says secret, password or token, or text that looks like a secret, **Then** the value is masked before it leaves the server.
6. **Given** a name no table can have, **Then** the server refuses it without asking the database; **Given** an unknown table, **Then** the page shows a problem.

### User Story 3 - Read an event (Priority: P2)

A person opens an event and reads its envelope (order, time, type and version, producer, actor, artifact, artifact version, flow run, caused by, fact id) and its payload as keys and values; a content hash opens the content; a switch shows the JSON and a button copies it. Chips by producer and a select by type narrow the events table.

**Independent Test**: Domain tests of `readableOf` and of the events filter; screenshots.

**Acceptance Scenarios**:

1. **Given** a payload with records, lists, numbers, times and hashes, **Then** each shows as its kind; values deeper than eight levels show as their JSON text.
2. **Given** a producer chip, **Then** the table keeps that producer's facts and the type select offers only its types.

### Edge Cases

- While the Tables view is open and the page visible, it reads the list and the page again every 2 seconds, since the board's stamp does not cover every table.
- A table drawer stays open when the board changes; a run drawer still follows its run.
- An unreachable database: both table reads answer a problem, never throw.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The page MUST show tabs for its views and keep the chosen view in the address.
- **FR-002**: `DevDatabase` MUST list every table of the schema with rows counted and size, and read a page of up to 100 rows of one table, newest first by the order rule of US2, searched and paged, binary columns as their size.
- **FR-003**: Every value of a table page MUST be masked by its column name and its text before it leaves the server.
- **FR-004**: A table name MUST match `^[a-z_][a-z0-9_]{0,62}$` and exist in the schema's catalog before any SQL names it; identifiers are quoted and the search is a bound parameter.
- **FR-005**: An event MUST open as its envelope and its readable payload, with a JSON switch and a copy button; events MUST filter by producer and type.
- **FR-006**: The dashboard MUST keep every guarantee in `apps/dashboard/AGENTS.md`: read only, live with heartbeat and reconnect, problems never crash, masked secrets, English interface.

## Out of Scope *(mandatory)*

- Views made for artifacts, launches and the installation: later specs.
- Writing, editing or deleting rows; sorting by any column; exporting a table.
- Tables outside the Quatilo schema.

## Deployment Context *(mandatory)*

A developer and operator tool on one machine, bound to loopback by default, no login, never on the internet; one dashboard per database.

## Critical Invariants *(mandatory)*

- The dashboard never writes: every session is read only and every read is one short SELECT.
- Every value leaves the server masked.
- A table that cannot be read shows a problem, never a crash.

## Success Criteria *(mandatory)*

- **SC-001**: The contract suite reads tables back on the fake and on PostgreSQL.
- **SC-002**: Domain tests cover the readable shape, the events filter, the table query, order and masking.
- **SC-003**: Screenshots of the Runs view, an opened event, the Tables view, a row drawer and dark mode, from the disposable browsers, reviewed.
- **SC-004**: `bun run check` passes.
