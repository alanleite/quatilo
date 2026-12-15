import { z } from "zod";

/** Components that produce events. Each event type lists the ones that own it. */
export const producers = ["studio", "orchestrator", "runner"] as const;
export type Producer = (typeof producers)[number];

/** Who caused an event. */
export const actorKinds = ["person", "component", "agent-session"] as const;
export type ActorKind = (typeof actorKinds)[number];

/** Envelope fields that a type may require; otherwise they are optional. */
export const optionalEnvelopeFields = [
  "artifact",
  "artifactVersion",
  "flowRun",
  "causedBy",
] as const;
export type OptionalEnvelopeField = (typeof optionalEnvelopeFields)[number];

/** The written form omits `order`; the read form requires it. */
export type EnvelopeForm = "written" | "read";

const nonEmptyString = z.string().min(1);

/**
 * Field schemas of the envelope (data-model.md, Envelope). They use no
 * refinements or transforms, so the exported JSON Schema states exactly what
 * they check.
 */
export const envelopeFields = {
  order: z.int().positive(),
  id: z.uuid(),
  time: z.iso.datetime({ offset: true }),
  actorId: nonEmptyString,
  artifact: nonEmptyString,
  artifactVersion: nonEmptyString,
  flowRun: nonEmptyString,
  causedBy: z.uuid(),
} as const;

export interface EnvelopeRules {
  type: string;
  version: number;
  owners: readonly Producer[];
  actorKinds: readonly ActorKind[];
  requires: readonly OptionalEnvelopeField[];
}

function literalOrEnum(values: readonly string[]): z.ZodType {
  const [first, ...rest] = values;
  if (first === undefined) throw new Error("expected at least one value");
  return rest.length === 0 ? z.literal(first) : z.enum([first, ...rest]);
}

/**
 * The strict envelope of one type and version, without `payload`, in the
 * given form.
 */
export function envelopeShape(
  rules: EnvelopeRules,
  form: EnvelopeForm,
): Record<string, z.ZodType> {
  return {
    ...(form === "read" ? { order: envelopeFields.order } : {}),
    id: envelopeFields.id,
    type: z.literal(rules.type),
    version: z.literal(rules.version),
    time: envelopeFields.time,
    producer: literalOrEnum(rules.owners),
    actor: z.strictObject({
      kind: literalOrEnum(rules.actorKinds),
      id: envelopeFields.actorId,
    }),
    ...Object.fromEntries(
      optionalEnvelopeFields.map((field) => {
        const schema = envelopeFields[field];
        return [
          field,
          rules.requires.includes(field) ? schema : schema.optional(),
        ];
      }),
    ),
  };
}
