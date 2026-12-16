// One API request, from its route to its answer
// (specs/007-studio/contracts/api.md). Every operation but signing in needs
// a valid token; every refusal becomes its error answer.
import {
  type Answer,
  bearerToken,
  contentTypeOf,
  type Operation,
  refusalAnswer,
  route,
} from "../domain/api.ts";
import type { Json } from "../domain/catalog.ts";
import { isProblems } from "../domain/catalog.ts";
import { isRefusal, refusal } from "../domain/errors.ts";
import { parseListQuery } from "../domain/list-query.ts";
import { personOf, signIn } from "./accounts.ts";
import { readCatalog, readFlows, type StudioPorts } from "./context.ts";
import {
  attachFile,
  downloadLibraryFile,
  readLibrary,
  setFileConsidered,
} from "./library.ts";
import {
  comment,
  listArtifacts,
  listArtifactSummaries,
  reactTo,
  readArtifact,
  readFile,
  readStep,
  readVersion,
  rename,
  reopen,
  restartExecutionRun,
  resolveExecutionRun,
  decideLaunchRequest,
  retry,
  saveOwnInput,
  setArchived,
  startFlow,
} from "./operations.ts";

export type HttpRequest = Readonly<{
  method: string;
  path: string;
  authorization: string | null;
  body: unknown;
  after?: string | null;
  archived?: string | null;
  query?: Readonly<Record<string, readonly string[]>>;
}>;

/** An answer, or the person and artifact of an updates stream for the composition point to open. */
export type Handled =
  | Answer
  | Readonly<{ stream: true; artifact: string; person: string }>
  | Readonly<{ collectionStream: true }>
  | Readonly<{ eventStream: true; artifact: string; after: string }>;

const ok = (status: number, body: unknown): Answer => ({
  status,
  body: body as Json,
});

const answer = (status: number, value: unknown): Answer =>
  isRefusal(value) ? refusalAnswer(value) : ok(status, value);

async function operate<Tx>(
  ports: StudioPorts<Tx>,
  op: Exclude<
    Operation,
    { op: "sign-in" | "sign-out" | "artifact-list" | "collection-updates" }
  >,
  person: string,
): Promise<Handled> {
  switch (op.op) {
    case "catalog": {
      const catalog = await readCatalog(ports);
      return isProblems(catalog)
        ? refusalAnswer(
            refusal(
              "workspace-invalid",
              "the catalog is invalid",
              catalog.problems,
            ),
          )
        : ok(200, catalog);
    }
    case "flows":
      return answer(200, await readFlows(ports));
    case "start":
      return answer(201, await startFlow(ports, person, op.flow, op.artifact));
    case "artifacts":
      return ok(200, { artifacts: await listArtifacts(ports, op.archived) });
    case "artifact":
      return answer(200, await readArtifact(ports, op.artifact, person));
    case "library":
      return answer(200, await readLibrary(ports, op.artifact));
    case "attach-file":
      return answer(201, await attachFile(ports, { ...op, person }));
    case "library-file": {
      const file = await downloadLibraryFile(ports, op.artifact, op.file);
      return isRefusal(file)
        ? refusalAnswer(file)
        : {
            status: 200,
            file: file.bytes,
            contentType: file.mediaType,
            downloadName: file.name,
          };
    }
    case "consider-file":
      return answer(200, await setFileConsidered(ports, { ...op, person }));
    case "archive-artifact":
    case "unarchive-artifact": {
      const result = await setArchived(
        ports,
        op.artifact,
        person,
        op.op === "archive-artifact",
      );
      return isRefusal(result) ? refusalAnswer(result) : ok(204, null);
    }
    case "rename-artifact": {
      const result = await rename(ports, op.artifact, op.title, person);
      return isRefusal(result) ? refusalAnswer(result) : ok(204, null);
    }
    case "updates": {
      const revision = await ports.store.revision(op.artifact);
      return revision === null
        ? refusalAnswer(refusal("not-found", `no artifact ${op.artifact}`))
        : { stream: true, artifact: op.artifact, person };
    }
    case "artifact-events":
    case "artifact-events-stream": {
      const revision = await ports.store.revision(op.artifact);
      if (revision === null)
        return refusalAnswer(
          refusal("not-found", `no artifact ${op.artifact}`),
        );
      if (op.op === "artifact-events-stream")
        return { eventStream: true, artifact: op.artifact, after: op.after };
      const events = await ports.artifactEvents.after(op.artifact, "0");
      return ok(200, { events, position: events.at(-1)?.position ?? "0" });
    }
    case "step":
      return answer(200, await readStep(ports, person, op.flowRun, op.step));
    case "version":
      return answer(
        200,
        await readVersion(ports, op.flowRun, op.step, op.number),
      );
    case "file": {
      const bytes = await readFile(
        ports,
        op.flowRun,
        op.step,
        op.number,
        op.path,
      );
      return isRefusal(bytes)
        ? refusalAnswer(bytes)
        : { status: 200, file: bytes, contentType: contentTypeOf(op.path) };
    }
    case "input": {
      const saved = await saveOwnInput(ports, { ...op, person });
      return isRefusal(saved) ? refusalAnswer(saved) : ok(204, null);
    }
    case "comment": {
      const made = await comment(ports, { ...op, person });
      return isRefusal(made) ? refusalAnswer(made) : ok(201, { id: made.id });
    }
    case "react": {
      const reacted = await reactTo(ports, {
        ...op,
        person,
        kind: op.reaction,
      });
      return isRefusal(reacted)
        ? refusalAnswer(reacted)
        : ok(201, { state: reacted.state });
    }
    case "restart": {
      const asked = await restartExecutionRun(ports, { ...op, person });
      return answer(202, asked);
    }
    case "resolve":
      return answer(202, await resolveExecutionRun(ports, { ...op, person }));
    case "launch-decision":
      return answer(202, await decideLaunchRequest(ports, { ...op, person }));
    case "reopen":
      return answer(201, await reopen(ports, { ...op, person }));
    case "retry": {
      const asked = await retry(ports, { ...op, person });
      return isRefusal(asked)
        ? refusalAnswer(asked)
        : ok(202, { state: asked.state });
    }
  }
}

export async function handleRequest<Tx>(
  ports: StudioPorts<Tx>,
  request: HttpRequest,
): Promise<Handled> {
  if (request.method === "POST" && request.path === "/sessions") {
    const op = route(request);
    if (isRefusal(op)) return refusalAnswer(op);
    if (op.op === "sign-in")
      return answer(201, await signIn(ports, op.username, op.password));
  }
  const token = bearerToken(request.authorization);
  const person = await personOf(ports, token);
  if (isRefusal(person)) return refusalAnswer(person);
  const op = route(request);
  if (isRefusal(op)) return refusalAnswer(op);
  if (op.op === "artifact-list") {
    const query = parseListQuery(request.query ?? {});
    if (query === null)
      return refusalAnswer(refusal("invalid-request", "invalid list query"));
    return answer(200, await listArtifactSummaries(ports, person, query));
  }
  if (op.op === "collection-updates") {
    if (Object.keys(request.query ?? {}).length > 0)
      return refusalAnswer(refusal("invalid-request", "invalid stream query"));
    return { collectionStream: true };
  }
  if (op.op === "sign-in")
    return refusalAnswer(refusal("not-found", "no such operation"));
  if (op.op === "sign-out") {
    await ports.store.endSession(token as string, ports.clock.now());
    return ok(204, null);
  }
  return operate(ports, op, person);
}
