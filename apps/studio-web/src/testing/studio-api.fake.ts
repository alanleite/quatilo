// An in-memory Studio for the StudioApi contract: accounts, form steps (no
// rounds), inputs, comments, reactions with the rule, and the updates signal.
// It starts no round for a step with skills.
import {
  type ApiRefusal,
  type Artifact,
  type ArtifactEvent,
  type ArtifactSummary,
  apiRefusal,
  type Catalog,
  type Comment,
  type Flow,
  type FlowField,
  type HistoryVersion,
  type Json,
  type ReactionKind,
  type Reopened,
  type ReopenOption,
  type Step,
  type StepState,
  type UpdateEvent,
} from "../domain/api.ts";
import type { StudioApi } from "../ports.ts";
import {
  briefFlow,
  catalogFile,
  followFlow,
  formFlow,
  noteFlow,
  pairFlow,
  pairInputFlow,
  password,
  teamFile,
} from "./workspace.ts";

type Member = { username: string; roles: readonly string[] };

function libraryType(name: string, bytes: Uint8Array): string | ApiRefusal {
  if (
    !name ||
    name === "." ||
    name === ".." ||
    [...name].some((character) => {
      const code = character.codePointAt(0) ?? 0;
      return (
        character === "/" || character === "\\" || code < 32 || code === 127
      );
    }) ||
    new TextEncoder().encode(name).length > 255
  )
    return apiRefusal(422, "invalid-file-name", "invalid name");
  if (bytes.length > 10_000_000)
    return apiRefusal(413, "file-too-large", "file too large");
  const lower = name.toLowerCase();
  if (lower === "fields.json" || /\.(html?|svg)$/.test(lower))
    return apiRefusal(422, "unsupported-file", "unsupported content");
  const prefix = (signature: number[]) =>
    signature.every((value, index) => bytes[index] === value);
  if (prefix([137, 80, 78, 71, 13, 10, 26, 10])) return "image/png";
  if (prefix([255, 216, 255])) return "image/jpeg";
  if (prefix([37, 80, 68, 70, 45])) return "application/pdf";
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return apiRefusal(422, "unsupported-file", "unsupported content");
  }
  if (lower.endsWith(".json")) {
    try {
      JSON.parse(text);
    } catch {
      return apiRefusal(422, "unsupported-file", "invalid JSON");
    }
    return "application/json";
  }
  return lower.endsWith(".md") ? "text/markdown" : "text/plain";
}

type Reaction = {
  person: string;
  reaction: ReactionKind;
  roles: readonly string[];
  counts: boolean;
  at: string;
  snapshot: Json;
  selectionRevision: number;
  selectionFiles: readonly string[];
};

type StepRow = {
  state: StepState;
  version: number | null;
  generationFiles: readonly { id: string; name: string }[] | null;
  inputs: Map<string, Json>;
  comments: Comment[];
  reactions: Reaction[];
  /** The step's versions before `version`, kept when a reopening or a new version replaced them. */
  earlier: HistoryVersion[];
};

type Run = {
  id: string;
  ordinal: number;
  flow: Flow;
  state: "running" | "finished" | "superseded";
  startedBy: string;
  startedAt: string;
  finishedAt: string | null;
  reopened: Reopened | null;
  supersededBy: string | null;
  steps: StepRow[];
};

/** The most characters a reopening's reason has after trimming (specs/110-reopen-step). */
const reasonLimit = 10_000;

type ArtifactRow = {
  id: string;
  createdBy: string;
  createdAt: string;
  archivedAt: string | null;
  archivedBy: string | null;
  title: string | null;
  titleEdited: boolean;
  updatedAt: string;
  runs: Run[];
};

const asFlow = (
  yaml:
    | typeof briefFlow
    | typeof formFlow
    | typeof pairFlow
    | typeof pairInputFlow
    | typeof followFlow
    | typeof noteFlow,
): Flow => ({
  id: yaml.id,
  name: yaml.name,
  version: yaml.version,
  requires: "requires" in yaml ? [...yaml.requires] : [],
  steps: yaml.steps.map((s) => ({
    id: s.id,
    name: s.name,
    skills: "skills" in s ? { ...s.skills } : {},
    fields: s.fields.map(
      (f): FlowField => ({
        name: f.name,
        component: f.component,
        props: { ...f.props },
        readOnly: "readOnly" in f ? f.readOnly : false,
        required: "required" in f ? f.required : false,
      }),
    ),
    rule: {
      minPeople: s.rule.minPeople,
      roles: "roles" in s.rule ? [...s.rule.roles] : [],
    },
  })),
});

const refusalOf = {
  unauthenticated: () => apiRefusal(401, "unauthenticated", "no valid session"),
  notFound: () => apiRefusal(404, "not-found", "not found"),
  conflict: (code: string) => apiRefusal(409, code, code),
};

const skilled = (step: Flow["steps"][number] | undefined) =>
  step?.skills.start !== undefined || step?.skills.revision !== undefined;

const isEmpty = (value: Json | undefined) =>
  value === undefined ||
  value === null ||
  (typeof value === "string" && value.trim() === "");

/** A fake Studio with `ana` (product) and `bea` (engineering), both with the workspace's password. */
export function createFakeStudioApi(
  options: {
    now?: () => string;
    id?: () => string;
    versionFiles?: (
      flowRun: string,
      step: string,
      version: number,
    ) => Readonly<Record<string, string>>;
  } = {},
): StudioApi {
  let counter = 0;
  const now = options.now ?? (() => new Date(0).toISOString());
  const nextId =
    options.id ??
    (() => {
      counter += 1;
      return `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`;
    });
  const members: Member[] = teamFile.members.map((m) => ({
    username: m.username,
    roles: [...m.roles],
  }));
  const flows = [
    asFlow(briefFlow),
    asFlow(followFlow),
    asFlow(formFlow),
    asFlow(noteFlow),
    asFlow(pairFlow),
    asFlow(pairInputFlow),
  ];
  /** The roles each flow lets reopen a step, read like Studio reads them from the workspace. */
  const reopenRoles = new Map<string, readonly string[]>(
    [
      briefFlow,
      followFlow,
      formFlow,
      noteFlow,
      pairFlow,
      pairInputFlow,
    ].flatMap((yaml) =>
      "reopen" in yaml ? [[yaml.id, [...yaml.reopen.roles]] as const] : [],
    ),
  );
  const tokens = new Map<string, string>();
  const artifacts: ArtifactRow[] = [];
  const libraries = new Map<
    string,
    {
      selectionRevision: number;
      files: {
        id: string;
        name: string;
        mediaType: string;
        size: number;
        considered: boolean;
        bytes: Uint8Array;
      }[];
      history: { file: string; person: string; action: string; at: string }[];
    }
  >();
  const libraryOperations = new Map<
    string,
    {
      fingerprint: string;
      result:
        | { id: string; considered: boolean; selectionRevision: number }
        | ApiRefusal;
    }
  >();
  const revisions = new Map<string, number>();
  let collection = 0;
  const waiters = new Set<() => void>();
  const eventLog: ArtifactEvent[] = [];
  const record = (
    artifact: string,
    type: string,
    extra: Record<string, Json>,
  ) => {
    eventLog.push({
      position: String(eventLog.length + 1),
      type,
      time: now(),
      artifact,
      ...extra,
    });
  };

  const changed = (artifact: string) => {
    revisions.set(artifact, (revisions.get(artifact) ?? 0) + 1);
    collection += 1;
    const row = artifacts.find((a) => a.id === artifact);
    if (row) row.updatedAt = now();
    for (const wake of [...waiters]) wake();
  };
  const person = (token: string) => tokens.get(token);
  const findRun = (id: string) => {
    for (const a of artifacts)
      for (const r of a.runs) if (r.id === id) return { artifact: a, run: r };
    return undefined;
  };
  const fieldsOf = (run: Run, index: number) =>
    run.flow.steps[index]?.fields ?? [];
  /** A version of a step as its history gives it. */
  const historyOf = (
    run: Run,
    index: number,
    row: StepRow,
  ): HistoryVersion => ({
    number: row.version ?? 1,
    generationFiles: row.generationFiles,
    ran: null,
    fields: fieldsOf(run, index).map((f) => ({ ...f })),
    files: [],
    inputs: [...row.inputs.entries()].map(([key, value]) => {
      const [p, field] = key.split("\u0000");
      return { person: p ?? "", field: field ?? "", value };
    }),
    comments: row.comments.map((c) => ({ ...c })),
    reactions: row.reactions.map(
      ({ selectionRevision: _r, selectionFiles: _f, ...r }) => ({ ...r }),
    ),
  });
  /** Opens a step's next version from its fields, keeping the one it had in its history. */
  const openStep = (run: Run, index: number, artifact: string) => {
    const row = run.steps[index];
    if (row) {
      if (row.version !== null) {
        row.earlier.push(historyOf(run, index, row));
        row.inputs = new Map();
        row.comments = [];
        row.reactions = [];
      }
      row.state = "open";
      row.version = (row.version ?? 0) + 1;
      row.generationFiles = (libraries.get(artifact)?.files ?? [])
        .filter((file) => file.considered)
        .map(({ id, name }) => ({ id, name }));
    }
  };
  /** The artifact's newest flow run, the only one whose finished steps may be reopened. */
  const newest = (artifact: ArtifactRow) =>
    artifact.runs.toSorted((a, b) => b.ordinal - a.ordinal)[0];
  /**
   * Why `who` may not reopen a step now, in Studio's order; the fake runs no
   * executions and merges no pull request, so it is never frozen or held.
   */
  const reopenRefusal = (
    artifact: ArtifactRow,
    run: Run,
    row: StepRow,
    who: string,
  ): ApiRefusal | undefined => {
    if (artifact.archivedAt !== null)
      return apiRefusal(
        409,
        "artifact-archived",
        "The artifact is archived; unarchive it before reopening a step.",
      );
    if (newest(artifact) !== run)
      return apiRefusal(
        409,
        "flow-run-not-newest",
        "Only a step of the artifact's newest flow run can be reopened.",
      );
    if (row.state !== "finished")
      return apiRefusal(
        409,
        "step-not-finished",
        "Only a finished step can be reopened.",
      );
    const roles = reopenRoles.get(run.flow.id) ?? [];
    const held = members.find((m) => m.username === who)?.roles ?? [];
    if (!roles.some((role) => held.includes(role)))
      return apiRefusal(
        403,
        "role-required",
        roles.length === 0
          ? "This flow lets nobody reopen a step."
          : `Reopening a step of this flow needs one of the roles ${roles.join(", ")}.`,
      );
    return undefined;
  };
  /** The `reopen` of a step: only on a finished step of the artifact's newest run. */
  const reopenOf = (
    artifact: ArtifactRow,
    run: Run,
    row: StepRow | undefined,
    who: string,
  ): { reopen?: ReopenOption } => {
    if (row?.state !== "finished" || newest(artifact) !== run) return {};
    const refused = reopenRefusal(artifact, run, row, who);
    return {
      reopen:
        refused === undefined
          ? { canReopen: true }
          : {
              canReopen: false,
              reason: { code: refused.code, message: refused.message },
            },
    };
  };

  /** Why a flow cannot start on an artifact, a new one when undefined, as Studio decides it. */
  const startRefusal = (
    flow: Flow,
    artifact: ArtifactRow | undefined,
  ): ApiRefusal | undefined => {
    if (artifact !== undefined && artifact.archivedAt !== null)
      return refusalOf.conflict("artifact-archived");
    if (artifact?.runs.some((r) => r.state === "running"))
      return refusalOf.conflict("flow-run-going");
    if (artifact?.runs.some((r) => r.flow.id === flow.id))
      return refusalOf.conflict("flow-already-ran");
    const missing = flow.requires.filter(
      (id) =>
        !artifact?.runs.some((r) => r.flow.id === id && r.state === "finished"),
    );
    return missing.length === 0
      ? undefined
      : apiRefusal(409, "requirements-unmet", "requirements-unmet", missing);
  };

  /** The artifact as Studio reads it; reading one (`who` given) adds whether each step can be reopened. */
  const artifactView = (a: ArtifactRow, who?: string): Artifact => ({
    id: a.id,
    title: a.title,
    createdBy: a.createdBy,
    createdAt: a.createdAt,
    archived: a.archivedAt !== null,
    archivedAt: a.archivedAt,
    archivedBy: a.archivedBy,
    flows: [...new Set(a.runs.map((r) => r.flow.id))].map((id) => {
      const runs = a.runs.filter((r) => r.flow.id === id);
      return {
        id,
        name: runs.at(-1)?.flow.name ?? id,
        finished: runs.some((r) => r.state === "finished"),
      };
    }),
    flowRuns: a.runs.map((r) => ({
      id: r.id,
      ordinal: r.ordinal,
      flow: { id: r.flow.id, name: r.flow.name, version: r.flow.version },
      state: r.state,
      startedBy: r.startedBy,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      reopened: r.reopened,
      supersededBy: r.supersededBy,
      steps: r.flow.steps.map((s, i) => ({
        id: s.id,
        name: s.name,
        state: r.steps[i]?.state ?? "waiting",
        version: r.steps[i]?.version ?? null,
        ...(who === undefined ? {} : reopenOf(a, r, r.steps[i], who)),
      })),
    })),
  });

  const inputKey = (personName: string, field: string) =>
    `${personName}\u0000${field}`;

  const snapshotOf = (
    run: Run,
    index: number,
    row: StepRow,
    who: string,
  ): Json =>
    Object.fromEntries(
      fieldsOf(run, index).flatMap((f) => {
        const value = row.inputs.get(inputKey(who, f.name));
        return isEmpty(value) ? [] : [[f.name, value as Json]];
      }),
    );

  const lastReactions = (row: StepRow, revision?: number) => {
    const reactions = row.reactions.filter(
      (reaction) =>
        revision === undefined || reaction.selectionRevision === revision,
    );
    return reactions.filter(
      (r, i) => !reactions.slice(i + 1).some((l) => l.person === r.person),
    );
  };

  const progress = (
    run: Run,
    index: number,
    row: StepRow,
    revision?: number,
  ) => {
    const rule = run.flow.steps[index]?.rule ?? { minPeople: 1, roles: [] };
    const counted = lastReactions(row, revision).filter((r) => r.counts);
    const missingRoles = rule.roles.filter(
      (role) => !counted.some((r) => r.roles.includes(role)),
    );
    return {
      minPeople: rule.minPeople,
      roles: [...rule.roles],
      counted: counted.map((r) => r.person),
      missingRoles,
      met: counted.length >= rule.minPeople && missingRoles.length === 0,
    };
  };

  const stepOf = (token: string, flowRun: string, stepId: string) => {
    const who = person(token);
    if (who === undefined) return refusalOf.unauthenticated();
    const found = findRun(flowRun);
    if (!found) return refusalOf.notFound();
    const index = found.run.flow.steps.findIndex((s) => s.id === stepId);
    const row = found.run.steps[index];
    if (index < 0 || row === undefined) return refusalOf.notFound();
    return { who, ...found, index, row };
  };

  const writable = (row: StepRow, version: number): ApiRefusal | undefined => {
    if (row.state === "finished") return refusalOf.conflict("step-finished");
    if (row.state === "waiting") return refusalOf.conflict("step-waiting");
    if (row.state === "writing") return refusalOf.conflict("round-writing");
    if (row.version !== version) return refusalOf.conflict("stale-version");
    return undefined;
  };

  /** The artifact as the versioned list answers it: its latest flow run and that run's current step. */
  const summaryOf = (a: ArtifactRow): ArtifactSummary => {
    const run = a.runs.at(-1);
    const index =
      run === undefined
        ? -1
        : run.steps.findIndex((row) => row.state !== "finished");
    const at =
      run === undefined ? -1 : index < 0 ? run.steps.length - 1 : index;
    const step = run?.flow.steps[at];
    const row = run?.steps[at];
    return {
      id: a.id,
      title: a.title,
      createdBy: a.createdBy,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
      archived: a.archivedAt !== null,
      archivedAt: a.archivedAt,
      archivedBy: a.archivedBy,
      flowRun:
        run === undefined
          ? null
          : {
              id: run.id,
              flow: {
                id: run.flow.id,
                name: run.flow.name,
                version: run.flow.version,
              },
              state: run.state,
              step:
                step === undefined || row === undefined
                  ? null
                  : {
                      id: step.id,
                      name: step.name,
                      state: row.state,
                      version: row.version,
                    },
            },
    };
  };

  /** Whether `who` has an action to take on the artifact's current step, as Studio's list decides it. */
  const needsMe = (a: ArtifactRow, who: string): boolean => {
    const run = a.runs.at(-1);
    if (run === undefined) return false;
    const index = run.steps.findIndex((row) => row.state !== "finished");
    const row = run.steps[index];
    const declared = run.flow.steps[index];
    if (row === undefined || declared === undefined) return false;
    if (row.state === "failed") return true;
    if (row.state !== "open") return false;
    const revision = libraries.get(a.id)?.selectionRevision ?? 0;
    const reacted = row.reactions.some(
      (r) => r.person === who && r.selectionRevision === revision,
    );
    const roles = members.find((m) => m.username === who)?.roles ?? [];
    const counts =
      declared.rule.roles.length === 0 ||
      roles.some((role) => declared.rule.roles.includes(role));
    return !reacted && counts;
  };

  const listOrder = (x: ArtifactRow, y: ArtifactRow) =>
    x.createdAt === y.createdAt
      ? x.id.localeCompare(y.id)
      : y.createdAt.localeCompare(x.createdAt);

  const api: StudioApi = {
    signIn: async (username, given) => {
      if (given !== password || !members.some((m) => m.username === username))
        return refusalOf.unauthenticated();
      const token = `token-${nextId()}`;
      tokens.set(token, username);
      return { token, username, expiresAt: "2999-01-01T00:00:00.000Z" };
    },
    signOut: async (token) => {
      if (!tokens.has(token)) return refusalOf.unauthenticated();
      tokens.delete(token);
      for (const wake of [...waiters]) wake();
      return null;
    },
    catalog: async (token) =>
      person(token) === undefined
        ? refusalOf.unauthenticated()
        : (structuredClone(catalogFile) as unknown as Catalog),
    flows: async (token) =>
      person(token) === undefined
        ? refusalOf.unauthenticated()
        : { flows, refused: [] },
    startFlowRun: async (token, flowId, artifactId) => {
      const who = person(token);
      if (who === undefined) return refusalOf.unauthenticated();
      const flow = flows.find((f) => f.id === flowId);
      if (!flow) return refusalOf.notFound();
      const existing =
        artifactId === null
          ? undefined
          : artifacts.find((a) => a.id === artifactId);
      if (artifactId !== null && !existing) return refusalOf.notFound();
      const refused = startRefusal(flow, existing);
      if (refused) return refused;
      const artifact = existing ?? {
        id: nextId(),
        createdBy: who,
        createdAt: now(),
        archivedAt: null,
        archivedBy: null,
        title: null,
        titleEdited: false,
        updatedAt: now(),
        runs: [],
      };
      if (!existing) artifacts.push(artifact);
      const run: Run = {
        id: nextId(),
        ordinal: artifact.runs.length + 1,
        flow,
        state: "running",
        startedBy: who,
        startedAt: now(),
        finishedAt: null,
        reopened: null,
        supersededBy: null,
        steps: flow.steps.map(() => ({
          state: "waiting",
          version: null,
          generationFiles: null,
          inputs: new Map(),
          comments: [],
          reactions: [],
          earlier: [],
        })),
      };
      artifact.runs.push(run);
      openStep(run, 0, artifact.id);
      record(artifact.id, "flow-run.started", {
        flowRun: run.id,
        person: who,
        flow: { id: flow.id, name: flow.name, version: flow.version },
      });
      if (flow.steps[0])
        record(artifact.id, "version.recorded", {
          flowRun: run.id,
          person: who,
          step: flow.steps[0].id,
          number: 1,
        });
      changed(artifact.id);
      return { artifact: artifact.id, flowRun: run.id };
    },
    artifacts: async (token, archived = false) =>
      person(token) === undefined
        ? refusalOf.unauthenticated()
        : artifacts
            .filter((a) => (a.archivedAt !== null) === archived)
            .map((a) => artifactView(a)),
    artifactList: async (token, query) => {
      const who = person(token);
      if (who === undefined) return refusalOf.unauthenticated();
      const invalid = apiRefusal(400, "invalid-request", "invalid list query");
      const limit = query.limit ?? 50;
      if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 100 ||
        (query.step !== undefined && query.flow === undefined) ||
        (query.updatedSince !== undefined &&
          !Number.isFinite(Date.parse(query.updatedSince)))
      )
        return invalid;
      const archive = query.archive ?? "active";
      const filters = JSON.stringify([
        archive,
        query.flow ?? null,
        query.step ?? null,
        query.needsMe ?? false,
        query.executionStopped ?? false,
        query.updatedSince ?? null,
      ]);
      let after: Pick<ArtifactRow, "id" | "createdAt"> | null = null;
      if (query.cursor !== undefined) {
        try {
          const [given, createdAt, id] = JSON.parse(atob(query.cursor)) as [
            string,
            string,
            string,
          ];
          if (given !== filters) return invalid;
          after = { id, createdAt };
        } catch {
          return invalid;
        }
      }
      const matching = artifacts
        .toSorted(listOrder)
        .filter(
          (a) =>
            archive === "all" ||
            (archive === "archived") === (a.archivedAt !== null),
        )
        .filter((a) => {
          if (query.flow === undefined) return true;
          const summary = summaryOf(a);
          return (
            summary.flowRun?.flow.id === query.flow &&
            (query.step === undefined ||
              (summary.flowRun.state === "running" &&
                summary.flowRun.step?.id === query.step))
          );
        })
        .filter(
          (a) =>
            query.updatedSince === undefined ||
            Date.parse(a.updatedAt) >= Date.parse(query.updatedSince),
        )
        .filter((a) => !query.needsMe || needsMe(a, who))
        // The fake runs no executions, so none is stopped.
        .filter(() => query.executionStopped !== true);
      const rest =
        after === null
          ? matching
          : matching.filter((a) => listOrder(a, after as ArtifactRow) > 0);
      const page = rest.slice(0, limit);
      const last = page.at(-1);
      return {
        artifacts: page.map(summaryOf),
        nextCursor:
          limit < rest.length && last !== undefined
            ? btoa(JSON.stringify([filters, last.createdAt, last.id]))
            : null,
      };
    },
    archiveArtifact: async (token, id) => {
      const who = person(token);
      if (who === undefined) return refusalOf.unauthenticated();
      const found = artifacts.find((a) => a.id === id);
      if (!found) return refusalOf.notFound();
      if (found.archivedAt !== null)
        return refusalOf.conflict("artifact-archived");
      if (
        found.runs.some((r) => r.steps.some((step) => step.state === "writing"))
      )
        return refusalOf.conflict("artifact-busy");
      found.archivedAt = now();
      found.archivedBy = who;
      record(id, "artifact.archived", { person: who });
      changed(id);
      return null;
    },
    unarchiveArtifact: async (token, id) => {
      const who = person(token);
      if (who === undefined) return refusalOf.unauthenticated();
      const found = artifacts.find((a) => a.id === id);
      if (!found) return refusalOf.notFound();
      if (found.archivedAt === null)
        return refusalOf.conflict("artifact-not-archived");
      found.archivedAt = null;
      found.archivedBy = null;
      record(id, "artifact.unarchived", { person: who });
      changed(id);
      return null;
    },
    renameArtifact: async (token, id, title) => {
      const who = person(token);
      if (who === undefined) return refusalOf.unauthenticated();
      if (title.trim() === "")
        return apiRefusal(400, "invalid-request", "the title is empty");
      const found = artifacts.find((a) => a.id === id);
      if (!found) return refusalOf.notFound();
      if (found.archivedAt !== null)
        return refusalOf.conflict("artifact-archived");
      if (found.titleEdited && found.title === title) return null;
      found.title = title;
      found.titleEdited = true;
      record(id, "artifact.title-changed", { person: who, title });
      changed(id);
      return null;
    },
    library: async (token, id) => {
      if (person(token) === undefined) return refusalOf.unauthenticated();
      if (!artifacts.some((artifact) => artifact.id === id))
        return refusalOf.notFound();
      const library = libraries.get(id) ?? {
        selectionRevision: 0,
        files: [],
        history: [],
      };
      return {
        selectionRevision: library.selectionRevision,
        files: library.files.map(({ bytes: _bytes, ...file }) => file),
        history: [...library.history],
      };
    },
    attachFile: async (token, id, input, operationId) => {
      const who = person(token);
      if (who === undefined) return refusalOf.unauthenticated();
      const artifact = artifacts.find((item) => item.id === id);
      if (!artifact) return refusalOf.notFound();
      const bytes = new Uint8Array(await input.arrayBuffer());
      const library = libraries.get(id) ?? {
        selectionRevision: 0,
        files: [],
        history: [],
      };
      const key = JSON.stringify([id, who, operationId]);
      const fingerprint = JSON.stringify([
        "attach",
        input.name,
        input.type,
        new Bun.CryptoHasher("sha256").update(bytes).digest("hex"),
      ]);
      const previous = libraryOperations.get(key);
      if (previous)
        return previous.fingerprint === fingerprint
          ? previous.result
          : refusalOf.conflict("operation-conflict");
      const refuse = (result: ApiRefusal) => {
        libraryOperations.set(key, { fingerprint, result });
        return result;
      };
      if (artifact.archivedAt !== null)
        return refuse(refusalOf.conflict("artifact-archived"));
      const mediaType = libraryType(input.name, bytes);
      if (typeof mediaType !== "string") return refuse(mediaType);
      let file = library.files.find(
        (item) =>
          item.bytes.length === bytes.length &&
          item.bytes.every((byte, index) => byte === bytes[index]),
      );
      if (
        !file?.considered &&
        library.files.filter((item) => item.considered).length >= 20
      )
        return refuse(refusalOf.conflict("library-full"));
      if (
        !file &&
        library.files.reduce((sum, item) => sum + item.size, 0) + bytes.length >
          100_000_000
      )
        return refuse(refusalOf.conflict("library-full"));
      if (!file) {
        file = {
          id: nextId(),
          name: input.name,
          mediaType,
          size: input.size,
          considered: true,
          bytes,
        };
        library.files.push(file);
        library.selectionRevision++;
      } else if (!file.considered) {
        file.considered = true;
        library.selectionRevision++;
      }
      library.history.push({
        file: file.id,
        person: who,
        action: "attached",
        at: now(),
      });
      libraries.set(id, library);
      changed(id);
      const result = {
        id: file.id,
        considered: true,
        selectionRevision: library.selectionRevision,
      };
      libraryOperations.set(key, { fingerprint, result });
      return result;
    },
    considerFile: async (token, id, fileId, considered, operationId) => {
      const who = person(token);
      if (who === undefined) return refusalOf.unauthenticated();
      const artifact = artifacts.find((item) => item.id === id);
      const library = libraries.get(id);
      const file = library?.files.find((item) => item.id === fileId);
      if (!artifact || !library || !file) return refusalOf.notFound();
      const key = JSON.stringify([id, who, operationId]);
      const fingerprint = JSON.stringify(["consider", fileId, considered]);
      const previous = libraryOperations.get(key);
      if (previous)
        return previous.fingerprint === fingerprint
          ? previous.result
          : refusalOf.conflict("operation-conflict");
      const refuse = (result: ApiRefusal) => {
        libraryOperations.set(key, { fingerprint, result });
        return result;
      };
      if (artifact.archivedAt !== null)
        return refuse(refusalOf.conflict("artifact-archived"));
      if (
        considered &&
        !file.considered &&
        library.files.filter((item) => item.considered).length >= 20
      )
        return refuse(refusalOf.conflict("library-full"));
      if (file.considered !== considered) {
        file.considered = considered;
        library.selectionRevision++;
        library.history.push({
          file: file.id,
          person: who,
          action: considered ? "considered" : "disregarded",
          at: now(),
        });
        changed(id);
      }
      const result = {
        id: file.id,
        considered,
        selectionRevision: library.selectionRevision,
      };
      libraryOperations.set(key, { fingerprint, result });
      return result;
    },
    downloadFile: async (token, id, fileId) => {
      if (person(token) === undefined) return refusalOf.unauthenticated();
      const file = libraries.get(id)?.files.find((item) => item.id === fileId);
      return file
        ? new Blob([new Uint8Array(file.bytes)], { type: file.mediaType })
        : refusalOf.notFound();
    },
    artifact: async (token, id) => {
      const who = person(token);
      if (who === undefined) return refusalOf.unauthenticated();
      const found = artifacts.find((a) => a.id === id);
      return found
        ? {
            ...artifactView(found, who),
            executionRuns: [],
            startable: flows.map((f) => {
              const refused = startRefusal(f, found);
              return refused === undefined
                ? { id: f.id, name: f.name, canStart: true }
                : {
                    id: f.id,
                    name: f.name,
                    canStart: false,
                    reason: {
                      code: refused.code,
                      message: refused.message,
                      ...(refused.code === "requirements-unmet"
                        ? { missing: refused.problems }
                        : {}),
                    },
                  };
            }),
          }
        : refusalOf.notFound();
    },
    step: async (token, flowRun, stepId) => {
      const s = stepOf(token, flowRun, stepId);
      if ("kind" in s) return s;
      const { who, run, index, row } = s;
      const declared = run.flow.steps[index];
      const fields = fieldsOf(run, index);
      const open = row.state === "open" && run.state !== "superseded";
      const finished = row.state === "finished";
      const reopen = reopenOf(s.artifact, run, row, who);
      const library = libraries.get(s.artifact.id);
      const revision = finished
        ? (row.reactions.at(-1)?.selectionRevision ?? 0)
        : (library?.selectionRevision ?? 0);
      const unfilled = fields.some(
        (f) =>
          f.required &&
          !f.readOnly &&
          isEmpty(row.inputs.get(inputKey(who, f.name))),
      );
      const view: Step = {
        artifact: s.artifact.id,
        flowRun,
        selectionRevision: revision,
        consideredFiles: (library?.files ?? [])
          .filter((file) =>
            finished
              ? (row.reactions.at(-1)?.selectionFiles.includes(file.id) ??
                false)
              : file.considered,
          )
          .map(({ id, name, size }) => ({ id, name, size })),
        step: {
          id: stepId,
          name: declared?.name ?? stepId,
          state: row.state,
          fields: fields.map((f) => f.name),
          skills: { ...declared?.skills },
        },
        current:
          !finished && row.version !== null
            ? {
                number: row.version,
                generationFiles: row.generationFiles,
                ran: null,
                fields: fields.map((f) => ({
                  ...f,
                  ...(f.readOnly
                    ? {}
                    : { input: row.inputs.get(inputKey(who, f.name)) ?? null }),
                })),
                files: [],
                comments: row.comments.map((c) => ({ ...c })),
                reactions: lastReactions(row, revision).map((r) => ({
                  person: r.person,
                  reaction: r.reaction,
                  roles: r.roles,
                  counts: r.counts,
                  at: r.at,
                  ...(r.person === who ? { snapshot: r.snapshot } : {}),
                })),
              }
            : null,
        round: null,
        rule: progress(run, index, row, revision),
        callerRoles: [
          ...(members.find((m) => m.username === who)?.roles ?? []),
        ],
        history: [
          ...row.earlier.map((h) => structuredClone(h)),
          ...(finished ? [historyOf(run, index, row)] : []),
        ],
        content: finished
          ? {
              number: row.version ?? 1,
              generationFiles: row.generationFiles,
              fields: fields.map((f) => ({ ...f })),
              files: [],
              approvals: lastReactions(row)
                .filter((r) => r.reaction === "approve")
                .map((r) => ({
                  person: r.person,
                  roles: r.roles,
                  counts: r.counts,
                  snapshot: r.snapshot,
                })),
            }
          : null,
        actions: open
          ? [
              ...(fields.some((f) => !f.readOnly)
                ? (["save-input"] as const)
                : []),
              "comment",
              ...(unfilled
                ? []
                : [
                    ...(fields.some((f) => !f.readOnly) && skilled(declared)
                      ? []
                      : (["approve"] as const)),
                    ...(declared?.skills.revision === undefined
                      ? []
                      : (["request-revision"] as const)),
                  ]),
            ]
          : reopen.reopen?.canReopen
            ? ["reopen"]
            : [],
        ...reopen,
      };
      return view;
    },
    versionFile: async (token, flowRun, stepId, version, path) => {
      const s = stepOf(token, flowRun, stepId);
      if ("kind" in s) return s;
      if (s.row.version !== version) return refusalOf.notFound();
      const files = options.versionFiles?.(flowRun, stepId, version) ?? {};
      return Object.hasOwn(files, path)
        ? (files[path] as string)
        : refusalOf.notFound();
    },
    downloadVersionFile: async (token, flowRun, stepId, version, path) => {
      const s = stepOf(token, flowRun, stepId);
      if ("kind" in s) return s;
      if (s.row.version !== version) return refusalOf.notFound();
      const files = options.versionFiles?.(flowRun, stepId, version) ?? {};
      return Object.hasOwn(files, path)
        ? new Blob([files[path] as string])
        : refusalOf.notFound();
    },
    saveInput: async (token, flowRun, stepId, field, version, value) => {
      const s = stepOf(token, flowRun, stepId);
      if ("kind" in s) return s;
      if (s.artifact.archivedAt !== null)
        return refusalOf.conflict("artifact-archived");
      if (s.run.state === "superseded")
        return refusalOf.conflict("flow-run-superseded");
      const refusal = writable(s.row, version);
      if (refusal) return refusal;
      const declared = fieldsOf(s.run, s.index).find((f) => f.name === field);
      if (!declared) return refusalOf.notFound();
      if (declared.readOnly) return refusalOf.conflict("not-an-input");
      const fits =
        value === null ||
        (declared.component === "number"
          ? typeof value === "number"
          : typeof value === "string");
      if (!fits) return refusalOf.conflict("invalid-value");
      s.row.inputs.set(inputKey(s.who, field), value);
      changed(s.artifact.id);
      return null;
    },
    comment: async (token, flowRun, stepId, version, field, text, anchor) => {
      const s = stepOf(token, flowRun, stepId);
      if ("kind" in s) return s;
      if (s.artifact.archivedAt !== null)
        return refusalOf.conflict("artifact-archived");
      if (s.run.state === "superseded")
        return refusalOf.conflict("flow-run-superseded");
      const refusal = writable(s.row, version);
      if (refusal) return refusal;
      if (!fieldsOf(s.run, s.index).some((entry) => entry.name === field))
        return refusalOf.notFound();
      const files = options.versionFiles?.(flowRun, stepId, version) ?? {};
      if (anchor?.file !== undefined && !Object.hasOwn(files, anchor.file))
        return refusalOf.notFound();
      const id = nextId();
      s.row.comments.push({
        id,
        field,
        person: s.who,
        text,
        at: now(),
        ...(anchor === undefined ? {} : { anchor }),
      });
      changed(s.artifact.id);
      return { id };
    },
    react: async (
      token,
      flowRun,
      stepId,
      version,
      reaction,
      selectionRevision = 0,
    ) => {
      const s = stepOf(token, flowRun, stepId);
      if ("kind" in s) return s;
      if (s.artifact.archivedAt !== null)
        return refusalOf.conflict("artifact-archived");
      if (s.run.state === "superseded")
        return refusalOf.conflict("flow-run-superseded");
      const refusal = writable(s.row, version);
      if (refusal) return refusal;
      const revision = libraries.get(s.artifact.id)?.selectionRevision ?? 0;
      if (selectionRevision !== revision)
        return refusalOf.conflict("stale-selection");
      const { run, index, row, who } = s;
      if (
        reaction === "approve" &&
        skilled(run.flow.steps[index]) &&
        fieldsOf(run, index).some((f) => !f.readOnly)
      )
        return refusalOf.conflict("inputs-require-review");
      if (
        reaction === "request-revision" &&
        run.flow.steps[index]?.skills.revision === undefined
      )
        return refusalOf.conflict("no-revision-skill");
      if (
        fieldsOf(run, index).some(
          (f) =>
            f.required &&
            !f.readOnly &&
            isEmpty(row.inputs.get(inputKey(who, f.name))),
        )
      )
        return refusalOf.conflict("required-input");
      const roles =
        members.find((m) => m.username === who)?.roles ??
        ([] as readonly string[]);
      const rule = run.flow.steps[index]?.rule;
      const snapshot = snapshotOf(run, index, row, who);
      const latest = row.reactions.findLast((r) => r.person === who);
      if (
        latest !== undefined &&
        latest.selectionRevision === revision &&
        latest.reaction === reaction &&
        JSON.stringify(latest.roles.toSorted()) ===
          JSON.stringify(roles.toSorted()) &&
        JSON.stringify(latest.snapshot) === JSON.stringify(snapshot)
      )
        return { state: row.state };
      row.reactions.push({
        person: who,
        reaction,
        roles,
        counts:
          (rule?.roles.length ?? 0) === 0 ||
          roles.some((r) => rule?.roles.includes(r)),
        at: now(),
        snapshot,
        selectionRevision: revision,
        selectionFiles: (libraries.get(s.artifact.id)?.files ?? [])
          .filter((file) => file.considered)
          .map((file) => file.id),
      });
      record(
        s.artifact.id,
        reaction === "approve"
          ? "version.approved"
          : "version.revision-requested",
        {
          flowRun,
          person: who,
          step: stepId,
          number: version,
        },
      );
      const rule2 = progress(run, index, row, revision);
      if (
        rule2.met &&
        lastReactions(row, revision).some(
          (r) => r.counts && r.reaction === "request-revision",
        )
      ) {
        row.state = "writing";
      } else if (rule2.met) {
        row.state = "finished";
        record(s.artifact.id, "step.finished", {
          flowRun,
          person: who,
          step: stepId,
          number: version,
        });
        if (index + 1 < run.steps.length) {
          openStep(run, index + 1, s.artifact.id);
          const next = run.flow.steps[index + 1];
          if (next)
            record(s.artifact.id, "version.recorded", {
              flowRun,
              person: who,
              step: next.id,
              number: 1,
            });
        } else {
          run.state = "finished";
          run.finishedAt = now();
          record(s.artifact.id, "flow-run.finished", {
            flowRun,
            person: who,
            flow: run.flow.id,
          });
        }
      }
      changed(s.artifact.id);
      return { state: row.state };
    },
    retry: async (token, flowRun, stepId) => {
      const s = stepOf(token, flowRun, stepId);
      if ("kind" in s) return s;
      if (s.artifact.archivedAt !== null)
        return refusalOf.conflict("artifact-archived");
      if (s.run.state === "superseded")
        return refusalOf.conflict("flow-run-superseded");
      return refusalOf.conflict("round-not-failed");
    },
    reopenStep: async (token, flowRun, stepId, reason) => {
      if (person(token) === undefined) return refusalOf.unauthenticated();
      const trimmed = typeof reason === "string" ? reason.trim() : "";
      if (trimmed.length === 0 || trimmed.length > reasonLimit)
        return apiRefusal(
          400,
          "invalid-request",
          `the reason has 1 to ${reasonLimit} characters`,
        );
      const s = stepOf(token, flowRun, stepId);
      if ("kind" in s) return s;
      const { who, artifact, run: old, index } = s;
      const refused = reopenRefusal(artifact, old, s.row, who);
      if (refused) return refused;
      const copy = (row: StepRow, state: StepState): StepRow => ({
        state,
        version: row.version,
        generationFiles: row.generationFiles,
        inputs: new Map(row.inputs),
        comments: row.comments.map((c) => ({ ...c })),
        reactions: row.reactions.map((r) => ({ ...r })),
        earlier: structuredClone(row.earlier),
      });
      const run: Run = {
        id: nextId(),
        ordinal: Math.max(...artifact.runs.map((r) => r.ordinal)) + 1,
        flow: old.flow,
        state: "running",
        startedBy: who,
        startedAt: now(),
        finishedAt: null,
        reopened: {
          flowRun: old.id,
          step: stepId,
          reason,
          by: who,
          at: now(),
        },
        supersededBy: null,
        steps: old.steps.map((row, i) =>
          copy(row, i < index ? "finished" : "waiting"),
        ),
      };
      old.state = "superseded";
      old.supersededBy = run.id;
      artifact.runs.push(run);
      record(artifact.id, "step.reopened", {
        flowRun: old.id,
        person: who,
        step: stepId,
        number: s.row.version ?? 1,
        newFlowRun: run.id,
      });
      old.steps.forEach((row, i) => {
        const step = old.flow.steps[i];
        if (i < index || row.state !== "finished" || step === undefined) return;
        record(artifact.id, "version.approval-lost", {
          flowRun: old.id,
          step: step.id,
          number: row.version ?? 1,
          reopenedStep: stepId,
          approvals: lastReactions(row)
            .filter((r) => r.reaction === "approve" && r.counts)
            .map((r) => ({ person: r.person, roles: [...r.roles] })),
        });
      });
      record(artifact.id, "flow-run.started", {
        flowRun: run.id,
        person: who,
        flow: {
          id: run.flow.id,
          name: run.flow.name,
          version: run.flow.version,
        },
      });
      const reopened = run.steps[index];
      if (reopened !== undefined && skilled(run.flow.steps[index]))
        // The fake runs no round: a step with skills waits on its revision round.
        reopened.state = "writing";
      else {
        openStep(run, index, artifact.id);
        record(artifact.id, "version.recorded", {
          flowRun: run.id,
          person: who,
          step: stepId,
          number: reopened?.version ?? 1,
        });
      }
      changed(artifact.id);
      return { artifact: artifact.id, flowRun: run.id };
    },
    // The fake runs no executions, so every artifact has none to run again.
    resolveExecutionRun: async (token) => {
      if (person(token) === undefined) return refusalOf.unauthenticated();
      return refusalOf.notFound();
    },
    decideLaunch: async (token) => {
      if (person(token) === undefined) return refusalOf.unauthenticated();
      return refusalOf.notFound();
    },
    restartExecutionRun: async (token) => {
      if (person(token) === undefined) return refusalOf.unauthenticated();
      return refusalOf.notFound();
    },
    artifactEvents: async (token, artifact) => {
      if (person(token) === undefined) return refusalOf.unauthenticated();
      if (!artifacts.some((a) => a.id === artifact))
        return refusalOf.notFound();
      const events = eventLog.filter((event) => event.artifact === artifact);
      return {
        events: structuredClone(events),
        position: events.at(-1)?.position ?? "0",
      };
    },
    artifactEventStream: (token, artifact, after, signal) => ({
      async *[Symbol.asyncIterator]() {
        if (person(token) === undefined) {
          yield refusalOf.unauthenticated();
          return;
        }
        if (!artifacts.some((a) => a.id === artifact)) {
          yield refusalOf.notFound();
          return;
        }
        let position = after;
        while (!signal.aborted) {
          if (person(token) === undefined) return;
          const events = eventLog.filter(
            (event) =>
              event.artifact === artifact &&
              BigInt(event.position) > BigInt(position),
          );
          if (events.length) {
            for (const event of events) {
              if (person(token) === undefined) return;
              position = event.position;
              yield structuredClone(event);
            }
            continue;
          }
          await new Promise<void>((wake) => {
            const done = () => {
              waiters.delete(done);
              signal.removeEventListener("abort", done);
              wake();
            };
            waiters.add(done);
            signal.addEventListener("abort", done);
          });
        }
      },
    }),
    listUpdates: (token, signal) => ({
      async *[Symbol.asyncIterator]() {
        if (person(token) === undefined) {
          yield refusalOf.unauthenticated();
          return;
        }
        let seen = collection;
        yield "open" as UpdateEvent;
        while (!signal.aborted) {
          if (person(token) === undefined) return;
          if (collection !== seen) {
            seen = collection;
            yield "changed" as UpdateEvent;
            continue;
          }
          await new Promise<void>((wake) => {
            const done = () => {
              waiters.delete(done);
              signal.removeEventListener("abort", done);
              wake();
            };
            waiters.add(done);
            signal.addEventListener("abort", done);
          });
        }
      },
    }),
    updates: (token, artifact, signal) => ({
      async *[Symbol.asyncIterator]() {
        if (person(token) === undefined) {
          yield refusalOf.unauthenticated();
          return;
        }
        let seen = revisions.get(artifact) ?? 0;
        yield "open" as UpdateEvent;
        while (!signal.aborted) {
          if (person(token) === undefined) return;
          if ((revisions.get(artifact) ?? 0) !== seen) {
            seen = revisions.get(artifact) ?? 0;
            yield "changed" as UpdateEvent;
            continue;
          }
          await new Promise<void>((wake) => {
            const done = () => {
              waiters.delete(done);
              signal.removeEventListener("abort", done);
              wake();
            };
            waiters.add(done);
            signal.addEventListener("abort", done);
          });
        }
      },
    }),
  };
  return api;
}
