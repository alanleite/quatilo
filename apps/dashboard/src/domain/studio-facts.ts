// Studio's facts as sentences about the work (docs/architecture/studio.md,
// "Facts Studio writes"): who did what to which version of which step of which
// flow, named as the runs are named, and tied to the round's run that wrote
// the version. Names come only from the board: a flow's name from
// `flow-run.started` or a round's request, a step's name from a round's
// request, else their ids as labels.
import { labelOf } from "./names.ts";
import type { FactRow, WorkItemRow } from "./rows.ts";

export type StudioKind =
  | "approval"
  | "revision"
  | "version"
  | "lifecycle"
  | "failure";

export type StudioStory = Readonly<{
  /** The person's id, or "Studio" for Studio's own facts. */
  by: string;
  byPerson: boolean;
  /** The chip's text, such as "approved". */
  chip: string;
  kind: StudioKind;
  /** What happened, in plain words. */
  text: string;
  /** The step's name, or the flow's for a flow run fact. */
  subject: string;
  /** The version the fact is about, when it names one. */
  number: number | null;
  /** The work item of the round tied to the fact, when the board has it. */
  itemId: string | null;
}>;

export type StudioNames = Readonly<{
  /** The flow's name by flow run. */
  flows: ReadonlyMap<string, string>;
  /** The step's name by `<flow run>/<step>`. */
  steps: ReadonlyMap<string, string>;
  /** Work items of a round by `<flow run>/<step>`, oldest first. */
  rounds: ReadonlyMap<
    string,
    readonly Readonly<{ itemId: string; number: number | null; at: string }>[]
  >;
}>;

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

const count = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : null;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The first 8 characters of a UUID, as the Studio web app shows an artifact;
 * any other id whole, so two of them never read the same.
 */
export const shortId = (id: string): string =>
  uuid.test(id) ? id.slice(0, 8) : id;

/** The facts Studio writes, by type. */
export const studioFactTypes: readonly string[] = [
  "flow-run.started",
  "version.recorded",
  "version.approved",
  "version.revision-requested",
  "round.failed",
  "step.finished",
  "flow-run.finished",
];

export const isStudioFact = (fact: FactRow): boolean =>
  fact.producer === "studio" && studioFactTypes.includes(fact.type);

/** The flow, step and round names the board's items and facts hold. */
export function studioNamesOf(
  items: readonly WorkItemRow[],
  facts: readonly FactRow[],
): StudioNames {
  const ordered = items.toSorted((a, b) =>
    BigInt(a.seq) < BigInt(b.seq) ? -1 : BigInt(a.seq) > BigInt(b.seq) ? 1 : 0,
  );
  const requests = ordered.flatMap((item) => {
    const input = record(record(item.payload).input);
    const step = record(input.step);
    const stepId = text(step.id);
    if (item.flowRun === null || stepId === null) return [];
    return [
      {
        item,
        flowRun: item.flowRun,
        flow: text(record(record(input.flowRun).flow).name),
        stepId,
        stepName: text(step.name),
        number: count(step.version),
      },
    ];
  });
  const started = facts.flatMap((fact) => {
    const name = text(record(record(fact.payload).flow).name);
    return fact.type === "flow-run.started" &&
      fact.flowRun !== null &&
      name !== null
      ? [[fact.flowRun, name] as const]
      : [];
  });
  const finished = facts.flatMap((fact) => {
    const id = text(record(fact.payload).flow);
    return fact.type === "flow-run.finished" &&
      fact.flowRun !== null &&
      id !== null
      ? [[fact.flowRun, labelOf(id, "flow")] as const]
      : [];
  });
  return {
    flows: new Map([
      ...finished,
      ...requests.flatMap((r) =>
        r.flow === null ? [] : [[r.flowRun, r.flow] as const],
      ),
      ...started,
    ]),
    steps: new Map(
      requests.flatMap((r) =>
        r.stepName === null
          ? []
          : [[`${r.flowRun}/${r.stepId}`, r.stepName] as const],
      ),
    ),
    rounds: new Map(
      [...Map.groupBy(requests, (r) => `${r.flowRun}/${r.stepId}`)].map(
        ([key, own]) => [
          key,
          own.map((r) => ({
            itemId: r.item.id,
            number: r.number,
            at: r.item.enqueuedAt,
          })),
        ],
      ),
    ),
  };
}

const flowName = (fact: FactRow, names: StudioNames): string => {
  const known = fact.flowRun === null ? null : names.flows.get(fact.flowRun);
  if (known) return known;
  const flow = record(fact.payload).flow;
  const own = text(record(flow).name);
  if (own !== null) return own;
  const id = text(flow);
  if (id !== null) return labelOf(id, "flow");
  return fact.flowRun === null
    ? "a flow run"
    : `flow run ${shortId(fact.flowRun)}`;
};

const stepName = (fact: FactRow, step: string, names: StudioNames): string =>
  names.steps.get(`${fact.flowRun}/${step}`) ?? labelOf(step, "step");

/** The newest round item of a step, for a version, or enqueued before a time. */
function roundItem(
  fact: FactRow,
  step: string,
  number: number | null,
  names: StudioNames,
): string | null {
  const own = names.rounds.get(`${fact.flowRun}/${step}`) ?? [];
  const found =
    number === null
      ? own.filter((r) => Date.parse(r.at) <= Date.parse(fact.time))
      : own.filter((r) => r.number === number);
  return found.at(-1)?.itemId ?? null;
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** A Studio fact as a sentence, or null for any other fact or an unexpected payload. */
export function studioStoryOf(
  fact: FactRow,
  names: StudioNames,
): StudioStory | null {
  if (!isStudioFact(fact)) return null;
  const payload = record(fact.payload);
  const byPerson = fact.actorKind === "person";
  const by = byPerson ? fact.actorId : "Studio";
  const flow = flowName(fact, names);
  const base = { by, byPerson, number: null, itemId: null };

  if (fact.type === "flow-run.started") {
    const version = count(record(payload.flow).version);
    return {
      ...base,
      chip: "flow run started",
      kind: "lifecycle",
      subject: flow,
      text: `${by} started ${flow}${version === null ? "" : ` (flow version ${version})`}${fact.artifact === null ? "" : ` on artifact ${shortId(fact.artifact)}`}`,
    };
  }
  if (fact.type === "flow-run.finished")
    return {
      ...base,
      chip: "flow run finished",
      kind: "lifecycle",
      subject: flow,
      text: `${flow} finished: its last step finished${byPerson ? ` on ${by}'s approval` : ""}`,
    };

  const step = text(payload.step);
  if (step === null) return null;
  const name = stepName(fact, step, names);
  const number = count(payload.number);
  const where = `${name} in ${flow}`;
  const version =
    number === null ? `a version of ${where}` : `version ${number} of ${where}`;
  const tie = {
    ...base,
    subject: name,
    number,
    itemId: roundItem(
      fact,
      step,
      fact.type === "round.failed" ? null : number,
      names,
    ),
  };

  switch (fact.type) {
    case "version.approved":
    case "version.revision-requested": {
      const roles = Array.isArray(payload.roles)
        ? payload.roles.filter((role) => typeof role === "string")
        : [];
      const approved = fact.type === "version.approved";
      return {
        ...tie,
        chip: approved ? "approved" : "revision requested",
        kind: approved ? "approval" : "revision",
        text: `${by} ${approved ? "approved" : "requested a revision of"} ${version}${roles.length > 0 ? `, as ${roles.join(", ")}` : ""}${payload.counts === false ? " · does not count toward the rule" : ""}`,
      };
    }
    case "version.recorded": {
      if (payload.round !== null && text(payload.round) === null) return null;
      const fields = count(payload.fields);
      const files = count(payload.files);
      const sizes = [
        fields === null ? null : plural(fields, "field", "fields"),
        files === null ? null : plural(files, "file", "files"),
      ].filter((part) => part !== null);
      return {
        ...tie,
        chip: "version recorded",
        kind: "version",
        text: `Studio recorded ${version}, ${text(payload.round) === null ? "from the fields the flow declares" : "written by its round"}${byPerson ? `, on ${by}'s action` : ""}${sizes.length > 0 ? ` · ${sizes.join(", ")}` : ""}`,
      };
    }
    case "step.finished":
      return {
        ...tie,
        chip: "step finished",
        kind: "lifecycle",
        text: `${where} finished on version ${number ?? "?"}: its rule was met, every counted reaction an approval${byPerson ? `, the last by ${by}` : ""}`,
      };
    default: {
      const attempts = count(payload.attempts);
      const problems = Array.isArray(payload.problems)
        ? payload.problems.filter((p) => typeof p === "string")
        : [];
      return {
        ...tie,
        chip: "round failed",
        kind: "failure",
        text: `The round of ${where} failed${attempts === null ? "" : ` after ${plural(attempts, "attempt", "attempts")}`} and waits for a person${problems.length > 0 ? `: ${problems[0]}${problems.length > 1 ? ` (+${problems.length - 1} more)` : ""}` : ""}`,
      };
    }
  }
}
