# Implementation plan: Durable launch with protection

**Spec**: [spec.md](spec.md) | **Design**: [controller contract](contracts/controller.md), [data model](data-model.md), [research](research.md), [demonstration](quickstart.md)

## Approach

Use Quatilo's existing Bun, PostgreSQL, facts, workspace and capability ports. The Orchestrator owns a durable launch linked to the execution that admitted it. A named launch reader starts at the beginning independently of the execution reader so it can recover admitted facts predating this controller. It advances its position atomically with state, without calling providers. `orchestrator serve` also runs a scheduled watcher; the watcher reads and advances durable due state and invokes providers outside transactions. A test-only launcher calls the same server composition with a Clock and reads the clock value from the disposable fixture directory, retained through process restart. The production entry and `quatilo up` always use their normal clock, with no CLI or workspace override.

Reuse the Orchestrator store's transaction, fact projection and stable effect IDs. Add an ordered migration for a current launch projection indexed by admission, area and due time. Serialize state changes that claim an area or provider resource, record the current request or hold a service's launches; claim effects transactionally before invoking them. Retain flag and experiment ownership until the launch confirms the protective effects. A persisted claim without a matching outcome can be observed by operation ID, never blindly sent again. A newer request or observation cannot be overwritten by a late result. Existing simulation runs and their fact contracts remain readable.

The workspace's declared service supplies the mandatory service guardrail for opted-in launches. Confirm configuration and flag targeting before starting the observation window. Check both groups and the ungrouped service evidence through the existing capability boundary; preserve a verified breach even if another reading is unusable. Turn off and confirm the affected flag before ending its experiment. Verify the alert separately. There is no deploy rollback call; a person can record that the service needs reversal, which leaves a pending operator handoff without asserting it happened. Use current workspace restart roles for authorization and record roles at decision time.

Studio reuses the artifact activity projection, revision refresh and Needs me from stopped-execution resolution. Its decision route reads current ordered facts while holding the artifact row. Admission keeps the artifact busy atomically with execution completion; the archive gate examines the existing admitted or nonterminal work under the same artifact lock. The controller verifies the same request and permitted action again under its lock before an effect. Studio Web shows a launch section reachable from both the artifact and the shared pending view; it uses the Studio API, not the Orchestrator.

## Constitution check

- **I, II and III:** Workspaces select launches and roles; Studio records human decisions; verified merge admissions and frozen approved files are the only origin for an enabled launch.
- **IV and V:** Missing or invalid evidence holds. Verified breaches trigger only the explicitly approved protection; unknown effects are reconciled. A service deployment reversal is not issued by the controller.
- **VI and VII:** Existing provider boundaries and Runner isolation stay in use. The Studio API exposes no hashes, raw provider errors or secrets.
- **VIII:** Focused tests cover interruption, races and failures; the integrated demo labels simulated effects. The full integration suite runs once on the rebased head in the merge queue.
- **IX:** No new component, dependencies, provider API or cross-cutting technology. One durable projection and Studio API affordance add the state required for restart and human decisions.

## Code and verification boundaries

- `apps/orchestrator`: ordered migration, mutable projection behind the existing store and its fake, pure launch decisions and replay, admission and decision reader, scheduler, and controlled-clock integration scenario. Keep `launch:simulation` compatible.
- `packages/contracts`: managed launch fact shapes and Studio decision facts, preserving strict reads of the older simulation contracts. Regenerate schemas.
- `packages/fact-log`: ordered migration enforcing a person actor and Studio-only inserts for launch decisions, using the existing approval policy pattern without changing the frozen baseline.
- `apps/studio`: strict input, authenticated decision against current request, allowlisted public projection, artifact activity revision and role-aware pending filter, with real and fake store coverage.
- `apps/studio-web`: HTTP and fake adapters share a contract; existing shell, links and forms show phases, readings, requests and outcomes.
- Workspace examples and specs document the service guardrail. Architecture and Studio contracts describe the responsibilities; Build status records verified capability. Review changed site pages and the launch and pending screens in the disposable browser pool.
- No live vendor, GitHub merge, Quatilo Prod or a pilot company's installation access during tests or the demonstration. Before the PR, run `check`, `check:fast`, focused integrations and both review gates; record mutations proving the three critical invariants.
