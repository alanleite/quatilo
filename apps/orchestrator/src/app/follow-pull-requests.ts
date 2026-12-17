// Following the pull requests an execution run opened until they merge or
// close, also outside the Orchestrator (docs/architecture/orchestrator.md,
// "Merge"; specs/112-merged-outside). The fact reader
// `orchestrator-pull-requests` reads the whole log from its first fact: the
// Runner's `run.pull-request-ready` for one of the Orchestrator's work items
// starts a follow, and a later merge or close ends it. After each merge
// watcher pass, each followed pull request no run of its artifact owns now
// is read on the code host outside any transaction, and a merge or close
// seen there is recorded on the run as it is now, its row locked before the
// pull request's, unless a fact already recorded it.
import { isFactReadRefused } from "../domain/facts.ts";
import {
  endedSince,
  endingFacts,
  type FollowedPull,
  ownsItsPulls,
  pullEnded,
} from "../domain/follow.ts";
import { isUnreachable } from "../domain/merge.ts";
import { isProblems } from "../domain/workspace.ts";
import { type OrchestratorPorts, readServices } from "./context.ts";

export const pullRequestReaderName = "orchestrator-pull-requests";

/** A fact as the reader gives it: what the follow reads of it. */
export type PullRequestFact = Readonly<{
  type: string;
  order: number;
  artifact?: string;
  causedBy?: string;
  payload: Readonly<Record<string, unknown>>;
}>;

/** Starts or ends the follow of a pull request from one fact of the log; every other fact changes nothing. */
export async function handlePullRequestFact<Tx>(
  ports: OrchestratorPorts<Tx>,
  fact: PullRequestFact,
  tx: Tx,
): Promise<void> {
  const { service, number, url } = fact.payload;
  if (typeof service !== "string" || typeof number !== "number") return;
  if (endingFacts.has(fact.type)) {
    if (fact.artifact !== undefined)
      await ports.store.unfollowPullRequest(
        tx,
        { artifact: fact.artifact, service, number },
        fact.order,
      );
    return;
  }
  if (
    fact.type !== "run.pull-request-ready" ||
    fact.causedBy === undefined ||
    typeof url !== "string"
  )
    return;
  const runId = await ports.store.runOfWorkItem(tx, fact.causedBy);
  if (runId === null) return;
  const run = await ports.store.loadRun(tx, runId, false);
  if (run === null) return;
  await ports.store.followPullRequest(tx, {
    artifact: run.artifact,
    service,
    number,
    url,
    executionRun: run.id,
    since: fact.order,
  });
}

async function readOne<Tx>(
  ports: OrchestratorPorts<Tx>,
  pull: FollowedPull,
  repository: string,
): Promise<void> {
  const seen = await ports.codeHost.readState(repository, pull.number);
  if (isUnreachable(seen)) {
    ports.report(
      `the pull request ${pull.url} of ${pull.service} cannot be read: ${seen.unreachable}`,
    );
    return;
  }
  if (seen.state === "open") return;
  await ports.store.transaction(async (tx) => {
    const drop = { commit: false, result: null };
    const run = await ports.store.loadRun(tx, pull.executionRun, true);
    if (run === null) return drop;
    const current = await ports.store.followedPullRequest(tx, pull);
    if (current === null || current.executionRun !== run.id) return drop;
    const holder = await ports.store.holdingRun(tx, current.artifact);
    const holding =
      holder === null || holder === run.id
        ? null
        : await ports.store.loadRun(tx, holder, false);
    if (holding !== null && ownsItsPulls(holding)) return drop;
    const facts = await ports.facts.ofArtifact(tx, current.artifact);
    if (isFactReadRefused(facts)) return drop;
    await ports.store.unfollowPullRequest(tx, current);
    if (endedSince(current, facts)) return { commit: true, result: null };
    const fact = pullEnded(run, current, repository, seen, {
      id: ports.ids.next(),
      time: ports.clock.now(),
    });
    if (fact === null) return drop;
    await ports.facts.write(tx, [fact]);
    return { commit: true, result: null };
  });
}

/** Reads every followed pull request once; a defect in one does not stop the others. */
export async function followPullRequests<Tx>(
  ports: OrchestratorPorts<Tx>,
): Promise<void> {
  const followed = await ports.store.pullRequestsToRead();
  if (followed.length === 0) return;
  const services = await readServices(ports);
  if (isProblems(services)) {
    ports.report(
      `services: ${services.problems.join("; ")}; no followed pull request was read`,
    );
    return;
  }
  for (const pull of followed) {
    const service = services.find((s) => s.id === pull.service);
    if (service === undefined) {
      ports.report(
        `the pull request ${pull.url} belongs to the service ${pull.service}, which the workspace no longer declares; it is not read`,
      );
      continue;
    }
    try {
      await readOne(ports, pull, service.repository);
    } catch (error) {
      const message = (error as { message?: unknown } | null)?.message;
      ports.report(
        `the pull request ${pull.url}: following it met a defect: ${typeof message === "string" ? message : String(error)}`,
      );
    }
  }
}
