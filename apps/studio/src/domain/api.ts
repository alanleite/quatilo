// The Studio API's routes and bodies (specs/007-studio/contracts/api.md):
// which operation a request names, its parameters and its validated body.
import { type LaunchChoice, launchChoice } from "@quatilo/contracts";
import { z } from "zod";
import type { Json } from "./catalog.ts";
import { issuesOf } from "./catalog.ts";
import { type Refusal, type RefusalCode, refusal } from "./errors.ts";
import {
  fitsJsonBytes,
  isObject,
  json,
  type JsonObject,
  storableJson,
  storageString,
} from "./json.ts";
import { type RestartMode, restartModes } from "./restart.ts";
import type { CommentAnchor } from "./run.ts";

export type Operation =
  | Readonly<{ op: "sign-in"; username: string; password: string }>
  | Readonly<{ op: "sign-out" }>
  | Readonly<{ op: "artifact-list" }>
  | Readonly<{ op: "collection-updates" }>
  | Readonly<{ op: "catalog" }>
  | Readonly<{ op: "flows" }>
  | Readonly<{ op: "start"; flow: string; artifact: string | null }>
  | Readonly<{ op: "artifacts"; archived: boolean }>
  | Readonly<{ op: "artifact"; artifact: string }>
  | Readonly<{ op: "library"; artifact: string }>
  | Readonly<{
      op: "attach-file";
      artifact: string;
      name: string;
      operationId: string;
      declaredType: string;
      bytes: Uint8Array;
    }>
  | Readonly<{ op: "library-file"; artifact: string; file: string }>
  | Readonly<{
      op: "consider-file";
      artifact: string;
      file: string;
      operationId: string;
      considered: boolean;
    }>
  | Readonly<{ op: "rename-artifact"; artifact: string; title: string }>
  | Readonly<{ op: "archive-artifact"; artifact: string }>
  | Readonly<{ op: "unarchive-artifact"; artifact: string }>
  | Readonly<{ op: "updates"; artifact: string }>
  | Readonly<{ op: "artifact-events"; artifact: string }>
  | Readonly<{ op: "artifact-events-stream"; artifact: string; after: string }>
  | Readonly<{ op: "step"; flowRun: string; step: string }>
  | Readonly<{ op: "version"; flowRun: string; step: string; number: number }>
  | Readonly<{
      op: "file";
      flowRun: string;
      step: string;
      number: number;
      path: string;
    }>
  | Readonly<{
      op: "input";
      flowRun: string;
      step: string;
      field: string;
      version: number;
      value: Json;
    }>
  | Readonly<{
      op: "comment";
      flowRun: string;
      step: string;
      version: number;
      field: string;
      text: string;
      anchor?: CommentAnchor;
    }>
  | Readonly<{
      op: "react";
      flowRun: string;
      step: string;
      version: number;
      reaction: "approve" | "request-revision";
      selectionRevision?: number;
    }>
  | Readonly<{ op: "retry"; flowRun: string; step: string }>
  | Readonly<{ op: "reopen"; flowRun: string; step: string; reason: string }>
  | Readonly<{
      op: "restart";
      artifact: string;
      executionRun: string;
      mode: RestartMode;
      note: string | null;
    }>
  | Readonly<{
      op: "resolve";
      artifact: string;
      executionRun: string;
      note: string;
    }>
  | Readonly<{
      op: "launch-decision";
      artifact: string;
      launch: string;
      request: string;
      action: LaunchChoice;
      note: string;
    }>;

export type Request = Readonly<{
  method: string;
  /** The path, without the query, as received (percent-encoded). */
  path: string;
  /** The parsed JSON body, `undefined` when there is none, or a reason it is not JSON. */
  body: unknown;
  after?: string | null;
  /** The `archived` query parameter, null when absent; a repeated one is refused. */
  archived?: string | null;
}>;

const uuid = z.uuid();
const versionNumber = z.number().int().positive();

const commentAnchor = z.strictObject({
  data: z.custom<JsonObject>(
    (value) =>
      isObject(value) &&
      fitsJsonBytes(value, 4096) &&
      storableJson(value, 2048),
    "must be a storable JSON object of at most 4 KiB",
  ),
  file: z.string().min(1).refine(storageString).optional(),
});

const bodies = {
  "sign-in": z.strictObject({
    username: z.string().min(1).max(64),
    password: z.string().min(1).max(1024),
  }),
  start: z.strictObject({ flow: z.string().min(1), artifact: uuid.optional() }),
  title: z.strictObject({
    title: z.string().refine((value) => value.trim().length > 0),
  }),
  input: z.strictObject({ version: versionNumber, value: json }),
  comment: z.strictObject({
    version: versionNumber,
    field: z.string().min(1),
    text: z.string().min(1).max(10_000).refine(storageString),
    anchor: commentAnchor.optional(),
  }),
  react: z.strictObject({
    version: versionNumber,
    reaction: z.enum(["approve", "request-revision"]),
    selectionRevision: z.number().int().nonnegative().optional(),
  }),
  empty: z.strictObject({}),
  consideration: z.strictObject({
    considered: z.boolean(),
    operationId: z.string().min(1).max(255),
  }),
  attachment: z.strictObject({
    name: z.string(),
    operationId: z.string().min(1).max(255),
    declaredType: z.string().max(255),
    bytes: z.instanceof(Uint8Array),
  }),
  restart: z.strictObject({
    mode: z.enum(restartModes).optional(),
    note: z.string().max(10_000).nullable().optional(),
  }),
  resolve: z.strictObject({ note: z.string().min(1).max(10_000) }),
  reopen: z.strictObject({
    reason: z
      .string()
      .refine(storageString)
      .refine((value) => value.trim().length > 0, "must not be blank")
      .refine(
        (value) => value.trim().length <= 10_000,
        "must have at most 10000 characters",
      ),
  }),
  launchDecision: z.strictObject({
    request: uuid,
    action: launchChoice,
    note: z.string().max(10_000).refine(storageString).default(""),
  }),
} as const;

const invalid = (message: string, problems?: readonly string[]) =>
  refusal("invalid-request", message, problems);

const decode = (segment: string): string | null => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
};

function body<K extends keyof typeof bodies>(
  key: K,
  raw: unknown,
): z.infer<(typeof bodies)[K]> | Refusal {
  const parsed = bodies[key].safeParse(raw);
  return parsed.success
    ? (parsed.data as z.infer<(typeof bodies)[K]>)
    : invalid("the body does not match", issuesOf(parsed.error, "body"));
}

const isRefusalValue = (v: unknown): v is Refusal =>
  typeof v === "object" &&
  v !== null &&
  (v as { kind?: unknown }).kind === "refusal";

/**
 * Every route Studio serves, as `apps/studio/openapi.yaml` documents it: a
 * request names an operation only through one of these. `{name}` is one path
 * segment that must pass its rule in `segmentRules`; `{path}`, always last,
 * is the rest of the path, one segment or more. No two routes match the same
 * request.
 */
export const routes = [
  { method: "POST", path: "/sessions" },
  { method: "DELETE", path: "/sessions" },
  { method: "GET", path: "/catalog" },
  { method: "GET", path: "/flows" },
  { method: "POST", path: "/flow-runs" },
  { method: "GET", path: "/v1/artifacts" },
  { method: "GET", path: "/v1/artifacts/updates" },
  { method: "GET", path: "/artifacts" },
  { method: "GET", path: "/artifacts/{artifact}" },
  { method: "PUT", path: "/artifacts/{artifact}/title" },
  { method: "POST", path: "/artifacts/{artifact}/archive" },
  { method: "POST", path: "/artifacts/{artifact}/unarchive" },
  { method: "GET", path: "/artifacts/{artifact}/updates" },
  { method: "GET", path: "/artifacts/{artifact}/events" },
  { method: "GET", path: "/artifacts/{artifact}/events/stream" },
  { method: "GET", path: "/artifacts/{artifact}/files" },
  { method: "POST", path: "/artifacts/{artifact}/files" },
  { method: "GET", path: "/artifacts/{artifact}/files/{file}" },
  { method: "PUT", path: "/artifacts/{artifact}/files/{file}/consideration" },
  {
    method: "POST",
    path: "/artifacts/{artifact}/execution-runs/{executionRun}/restart",
  },
  {
    method: "POST",
    path: "/artifacts/{artifact}/execution-runs/{executionRun}/resolve",
  },
  { method: "POST", path: "/artifacts/{artifact}/launches/{launch}/decisions" },
  { method: "GET", path: "/flow-runs/{flowRun}/steps/{step}" },
  {
    method: "GET",
    path: "/flow-runs/{flowRun}/steps/{step}/versions/{number}",
  },
  {
    method: "GET",
    path: "/flow-runs/{flowRun}/steps/{step}/versions/{number}/files/{path}",
  },
  { method: "PUT", path: "/flow-runs/{flowRun}/steps/{step}/inputs/{field}" },
  { method: "POST", path: "/flow-runs/{flowRun}/steps/{step}/comments" },
  { method: "POST", path: "/flow-runs/{flowRun}/steps/{step}/reactions" },
  { method: "POST", path: "/flow-runs/{flowRun}/steps/{step}/retry" },
  { method: "POST", path: "/flow-runs/{flowRun}/steps/{step}/reopen" },
] as const;

export type Route = (typeof routes)[number];

const isUuid = (segment: string) => uuid.safeParse(segment).success;
const nonEmpty = (segment: string) => segment !== "";

/** What each named path segment must be. */
export const segmentRules: Readonly<
  Record<string, (segment: string) => boolean>
> = {
  artifact: isUuid,
  file: isUuid,
  executionRun: isUuid,
  launch: isUuid,
  flowRun: isUuid,
  step: nonEmpty,
  field: nonEmpty,
  number: (segment) => /^[1-9][0-9]{0,8}$/.test(segment),
};

const parameterOf = (segment: string) =>
  /^\{([A-Za-z]+)\}$/.exec(segment)?.[1] ?? null;

/**
 * The route a method and path name, with its decoded parameters, or null.
 * Versioned paths are matched as written; the others after decoding each
 * segment, as Studio has always served them.
 */
export function matchRoute(
  method: string,
  path: string,
): Readonly<{ route: Route; params: Readonly<Record<string, string>> }> | null {
  const decoded = path.split("/").slice(1).map(decode);
  if (decoded.some((segment) => segment === null)) return null;
  const segments = decoded as string[];
  for (const candidate of routes) {
    if (candidate.method !== method) continue;
    if (candidate.path.startsWith("/v1/")) {
      if (path === candidate.path) return { route: candidate, params: {} };
      continue;
    }
    const template = candidate.path.split("/").slice(1);
    const rest = template.at(-1) === "{path}";
    if (
      rest
        ? segments.length < template.length
        : segments.length !== template.length
    )
      continue;
    const fits = template.every((part, index) => {
      const name = parameterOf(part);
      const segment = segments[index] as string;
      if (name === null) return part === segment;
      return name === "path" || (segmentRules[name]?.(segment) ?? false);
    });
    if (fits)
      return {
        route: candidate,
        params: Object.fromEntries(
          template.flatMap((part, index) => {
            const name = parameterOf(part);
            if (name === null) return [];
            return [
              [
                name,
                name === "path"
                  ? segments.slice(index).join("/")
                  : (segments[index] as string),
              ],
            ];
          }),
        ),
      };
  }
  return null;
}

/** The operation a request names, or why it names none. */
export function route(request: Request): Operation | Refusal {
  if (
    request.path
      .split("/")
      .slice(1)
      .some((segment) => decode(segment) === null)
  )
    return invalid("the path is not valid");
  const m = request.method;
  const notFound = refusal("not-found", `no operation ${m} ${request.path}`);
  const matched = matchRoute(m, request.path);
  if (matched === null) return notFound;
  const p = matched.params as Readonly<Record<string, string>>;
  const artifact = p.artifact as string;
  const at = { flowRun: p.flowRun as string, step: p.step as string };
  switch (`${matched.route.method} ${matched.route.path}`) {
    case "POST /sessions": {
      const input = body("sign-in", request.body);
      return isRefusalValue(input) ? input : { op: "sign-in", ...input };
    }
    case "DELETE /sessions":
      return { op: "sign-out" };
    case "GET /catalog":
      return { op: "catalog" };
    case "GET /flows":
      return { op: "flows" };
    case "POST /flow-runs": {
      const input = body("start", request.body);
      return isRefusalValue(input)
        ? input
        : { op: "start", flow: input.flow, artifact: input.artifact ?? null };
    }
    case "GET /v1/artifacts":
      return { op: "artifact-list" };
    case "GET /v1/artifacts/updates":
      return { op: "collection-updates" };
    case "GET /artifacts": {
      const archived = request.archived ?? "false";
      if (archived !== "true" && archived !== "false")
        return invalid("archived must be true or false");
      return { op: "artifacts", archived: archived === "true" };
    }
    case "GET /artifacts/{artifact}":
      return { op: "artifact", artifact };
    case "PUT /artifacts/{artifact}/title": {
      const input = body("title", request.body);
      return isRefusalValue(input)
        ? input
        : { op: "rename-artifact", artifact, title: input.title };
    }
    case "POST /artifacts/{artifact}/archive":
    case "POST /artifacts/{artifact}/unarchive": {
      const input = body("empty", request.body ?? {});
      if (isRefusalValue(input)) return input;
      return {
        op: matched.route.path.endsWith("/archive")
          ? "archive-artifact"
          : "unarchive-artifact",
        artifact,
      };
    }
    case "GET /artifacts/{artifact}/updates":
      return { op: "updates", artifact };
    case "GET /artifacts/{artifact}/events":
      return { op: "artifact-events", artifact };
    case "GET /artifacts/{artifact}/events/stream": {
      const after = request.after;
      if (
        typeof after !== "string" ||
        after.length > 16 ||
        !/^(0|[1-9][0-9]*)$/.test(after) ||
        BigInt(after) > BigInt(Number.MAX_SAFE_INTEGER)
      )
        return invalid("after must be a valid event position");
      return { op: "artifact-events-stream", artifact, after };
    }
    case "GET /artifacts/{artifact}/files":
      return { op: "library", artifact };
    case "POST /artifacts/{artifact}/files": {
      if (
        typeof request.body === "object" &&
        request.body !== null &&
        "tooLarge" in request.body &&
        request.body.tooLarge === true
      )
        return refusal("file-too-large", "upload exceeds the request limit");
      const input = body("attachment", request.body);
      return isRefusalValue(input)
        ? input
        : { op: "attach-file", artifact, ...input };
    }
    case "GET /artifacts/{artifact}/files/{file}":
      return { op: "library-file", artifact, file: p.file as string };
    case "PUT /artifacts/{artifact}/files/{file}/consideration": {
      const input = body("consideration", request.body);
      return isRefusalValue(input)
        ? input
        : { op: "consider-file", artifact, file: p.file as string, ...input };
    }
    case "POST /artifacts/{artifact}/execution-runs/{executionRun}/restart": {
      const input = body("restart", request.body ?? {});
      return isRefusalValue(input)
        ? input
        : {
            op: "restart",
            artifact,
            executionRun: p.executionRun as string,
            mode: input.mode ?? "from-scratch",
            note: input.note ?? null,
          };
    }
    case "POST /artifacts/{artifact}/execution-runs/{executionRun}/resolve": {
      const input = body("resolve", request.body);
      return isRefusalValue(input)
        ? input
        : {
            op: "resolve",
            artifact,
            executionRun: p.executionRun as string,
            note: input.note,
          };
    }
    case "POST /artifacts/{artifact}/launches/{launch}/decisions": {
      const input = body("launchDecision", request.body);
      return isRefusalValue(input)
        ? input
        : {
            op: "launch-decision",
            artifact,
            launch: p.launch as string,
            ...input,
          };
    }
    case "GET /flow-runs/{flowRun}/steps/{step}":
      return { op: "step", ...at };
    case "GET /flow-runs/{flowRun}/steps/{step}/versions/{number}":
      return { op: "version", ...at, number: Number(p.number) };
    case "GET /flow-runs/{flowRun}/steps/{step}/versions/{number}/files/{path}":
      return {
        op: "file",
        ...at,
        number: Number(p.number),
        path: p.path as string,
      };
    case "PUT /flow-runs/{flowRun}/steps/{step}/inputs/{field}": {
      const input = body("input", request.body);
      return isRefusalValue(input)
        ? input
        : {
            op: "input",
            ...at,
            field: p.field as string,
            version: input.version,
            value: input.value as Json,
          };
    }
    case "POST /flow-runs/{flowRun}/steps/{step}/comments": {
      const input = body("comment", request.body);
      if (isRefusalValue(input)) return input;
      const { anchor, ...comment } = input;
      return {
        op: "comment",
        ...at,
        ...comment,
        ...(anchor === undefined
          ? {}
          : {
              anchor: {
                data: anchor.data,
                ...(anchor.file === undefined ? {} : { file: anchor.file }),
              },
            }),
      };
    }
    case "POST /flow-runs/{flowRun}/steps/{step}/reactions": {
      const input = body("react", request.body);
      return isRefusalValue(input) ? input : { op: "react", ...at, ...input };
    }
    case "POST /flow-runs/{flowRun}/steps/{step}/retry":
      return { op: "retry", ...at };
    case "POST /flow-runs/{flowRun}/steps/{step}/reopen": {
      const input = body("reopen", request.body);
      return isRefusalValue(input)
        ? input
        : { op: "reopen", ...at, reason: input.reason.trim() };
    }
  }
  return notFound;
}

export type Answer =
  | Readonly<{ status: number; body: Json | null }>
  | Readonly<{
      status: 200;
      file: Uint8Array;
      contentType: string;
      downloadName?: string;
    }>;

/** The HTTP status of each refusal code. */
export const statusOf: Readonly<Record<RefusalCode, number>> = {
  "invalid-request": 400,
  unauthenticated: 401,
  "not-found": 404,
  "stale-version": 409,
  "stale-selection": 409,
  "file-too-large": 413,
  "library-full": 409,
  "unsupported-file": 422,
  "invalid-file-name": 422,
  "operation-conflict": 409,
  "round-writing": 409,
  "round-failed": 409,
  "step-finished": 409,
  "step-waiting": 409,
  "not-an-input": 409,
  "required-input": 409,
  "inputs-require-review": 409,
  "no-revision-skill": 409,
  "round-not-failed": 409,
  "flow-run-going": 409,
  "flow-already-ran": 409,
  "requirements-unmet": 409,
  "invalid-value": 409,
  "workspace-invalid": 422,
  "account-exists": 409,
  "unknown-account": 404,
  "invalid-password": 422,
  "not-a-member": 409,
  "execution-run-going": 409,
  "role-required": 403,
  "restart-mode-unavailable": 409,
  "artifact-archived": 409,
  "artifact-busy": 409,
  "artifact-not-archived": 409,
  "flow-run-superseded": 409,
  "flow-run-not-newest": 409,
  "step-not-finished": 409,
  "artifact-frozen": 409,
};

/** A refusal as the API answers it. */
export const refusalAnswer = (r: Refusal): Answer => ({
  status: statusOf[r.code],
  body: {
    error: {
      code: r.code,
      message: r.message,
      ...(r.problems === undefined ? {} : { problems: [...r.problems] }),
    },
  },
});

/** The content type of a version's file, from its extension. */
export function contentTypeOf(path: string): string {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  const types: Readonly<Record<string, string>> = {
    json: "application/json",
    md: "text/markdown; charset=utf-8",
    html: "text/html; charset=utf-8",
    txt: "text/plain; charset=utf-8",
  };
  return path.includes(".")
    ? (types[extension] ?? "application/octet-stream")
    : "application/octet-stream";
}

/** The bearer token of an `Authorization` header, or null. */
export function bearerToken(header: string | null): string | null {
  const match = /^Bearer ([0-9a-f]{64})$/.exec(header ?? "");
  return match?.[1] ?? null;
}
