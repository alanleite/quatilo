// What every use case shares: the ports, reading the workspace as it is now,
// and performing a decision in the transaction that read its artifact.
import {
  declaredProviders,
  isModelProblems,
  parseModels,
} from "@quatilo/contracts";
import {
  type Catalog,
  isProblems,
  type Problems,
  parseCatalog,
} from "../domain/catalog.ts";
import type { Context, WorkspaceModels } from "../domain/decisions.ts";
import { isRefusal, type Refusal, refusal } from "../domain/errors.ts";
import { type LoadedFlows, loadFlows } from "../domain/flow.ts";
import type { Artifact, Decided } from "../domain/run.ts";
import { parseOptions, type StudioOptions } from "../domain/workspace.ts";
import type {
  ArtifactEvents,
  Authentication,
  Clock,
  ContentStore,
  Facts,
  Ids,
  Roles,
  StudioStore,
  WorkRequests,
  Workspace,
} from "../ports.ts";

export type StudioPorts<Tx> = Readonly<{
  store: StudioStore<Tx>;
  work: WorkRequests<Tx>;
  facts: Facts<Tx>;
  artifactEvents: ArtifactEvents<Tx>;
  content: ContentStore;
  workspace: Workspace;
  auth: Authentication;
  roles: Roles;
  clock: Clock;
  ids: Ids;
}>;

/** Enough fresh ids for the largest decision. */
const idsPerDecision = 24;

export async function readCatalog<Tx>(
  ports: Pick<StudioPorts<Tx>, "workspace">,
): Promise<Catalog | Problems> {
  const file = await ports.workspace.catalog();
  return "unreadable" in file
    ? { problems: [`catalog.yaml cannot be read: ${file.unreadable}`] }
    : parseCatalog(file.parsed);
}

export async function readOptions<Tx>(
  ports: Pick<StudioPorts<Tx>, "workspace">,
): Promise<StudioOptions | Problems> {
  const file = await ports.workspace.options();
  if ("unreadable" in file)
    return { problems: [`studio.yaml cannot be read: ${file.unreadable}`] };
  const options = parseOptions(file.parsed);
  if (isProblems(options) || options.instructions === null)
    return isProblems(options)
      ? options
      : { session: options.session, instructions: null };
  const path = options.instructions;
  const text = await ports.workspace.text(path);
  return "unreadable" in text
    ? {
        problems: [
          `the round text ${path} that studio.yaml names cannot be read: ${text.unreadable}`,
        ],
      }
    : { session: options.session, instructions: text.text };
}

/** `models.yaml`, validated with the providers `opencode.json` declares. */
export async function readModels<Tx>(
  ports: Pick<StudioPorts<Tx>, "workspace">,
): Promise<WorkspaceModels | Problems> {
  const [models, opencode] = await Promise.all([
    ports.workspace.models(),
    ports.workspace.opencode(),
  ]);
  const providers =
    "unreadable" in opencode
      ? { problems: [`opencode.json cannot be read: ${opencode.unreadable}`] }
      : declaredProviders(opencode.parsed);
  const unreadable =
    "unreadable" in models
      ? [`models.yaml cannot be read: ${models.unreadable}`]
      : [];
  if (isModelProblems(providers))
    return { problems: [...unreadable, ...providers.problems] };
  if ("unreadable" in models) return { problems: unreadable };
  const file = parseModels(models.parsed, providers);
  return isModelProblems(file) ? file : { file, providers };
}

export async function readFlows<Tx>(
  ports: StudioPorts<Tx>,
): Promise<LoadedFlows | Refusal> {
  const catalog = await readCatalog(ports);
  if (isProblems(catalog))
    return refusal(
      "workspace-invalid",
      "the catalog is invalid",
      catalog.problems,
    );
  return loadFlows(await ports.workspace.flows(), catalog);
}

/** The time, fresh ids and the workspace as it is now. */
export async function contextOf<Tx>(
  ports: StudioPorts<Tx>,
  additionalIds = 0,
): Promise<Context> {
  const [catalog, options, models] = await Promise.all([
    readCatalog(ports),
    readOptions(ports),
    readModels(ports),
  ]);
  return {
    now: ports.clock.now(),
    ids: Array.from({ length: idsPerDecision + additionalIds }, () =>
      ports.ids.next(),
    ),
    catalog,
    options,
    models,
  };
}

/** Stores a decision's changes, enqueues its work, then writes its facts: the item lock before the fact write lock. */
export async function perform<Tx>(
  ports: StudioPorts<Tx>,
  tx: Tx,
  artifact: string,
  decided: Decided,
): Promise<void> {
  if (decided.changes.length > 0)
    await ports.store.apply(tx, artifact, decided.changes);
  for (const work of decided.work)
    await ports.work.enqueue(tx, work.event, work.attemptLimit);
  if (decided.facts.length > 0) await ports.facts.write(tx, decided.facts);
}

/**
 * Decides on the artifact of a flow run with its row locked, and performs
 * the decision in the same transaction; a refusal changes nothing.
 */
export async function decideOnRun<Tx, R extends Decided>(
  ports: StudioPorts<Tx>,
  flowRun: string,
  decide: (
    artifact: Artifact,
    context: Context,
  ) => R | Refusal | Promise<R | Refusal>,
): Promise<R | Refusal> {
  const context = await contextOf(ports);
  return ports.store.transaction<R | Refusal>(async (tx) => {
    const id = await ports.store.artifactOfFlowRun(tx, flowRun);
    const artifact =
      id === null ? null : await ports.store.loadArtifact(tx, id, true);
    if (artifact === null)
      return {
        commit: false,
        result: refusal("not-found", "no such flow run"),
      };
    if (artifact.archivedAt !== null)
      return {
        commit: false,
        result: refusal("artifact-archived", "the artifact is archived"),
      };
    const decided = await decide(artifact, context);
    if (isRefusal(decided)) return { commit: false, result: decided };
    await perform(ports, tx, artifact.id, decided);
    return { commit: true, result: decided };
  });
}
