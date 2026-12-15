import type { z } from "zod";
import type {
  ActorKind,
  envelopeFields,
  OptionalEnvelopeField,
  Producer,
} from "./envelope";

/** A fact is something that happened; work is something one component must do. */
export type EventKind = "fact" | "work";

export interface VersionDefinition {
  version: number;
  /** A strict object schema with no refinements or transforms. */
  payload: z.ZodObject;
}

/** Turns the payload of version `n` into the payload of version `n + 1`. */
// biome-ignore lint/suspicious/noExplicitAny: a converter receives the payload of its own version, which the registry has already validated
export type Converter = (payload: any) => unknown;

export interface EventTypeDefinition {
  /** Facts in the past tense (`version.approved`), work in the imperative (`session.run`). */
  type: string;
  kind: EventKind;
  /** The components that may produce events of this type; at least one. */
  owners: readonly [Producer, ...Producer[]];
  envelope: {
    requires: readonly OptionalEnvelopeField[];
    /** When absent, every actor kind is allowed. */
    actorKinds?: readonly ActorKind[];
  };
  /** Versions 1..N in order; N is the current version. */
  versions: readonly VersionDefinition[];
  /** `converters[n]` converts version `n` to `n + 1`, for every `n` below the current version. */
  converters: Readonly<Record<number, Converter>>;
}

export function defineEventType<const D extends EventTypeDefinition>(
  definition: D,
): D {
  return definition;
}

type Simplify<T> = { [K in keyof T]: T[K] } & {};

/** The output type of an envelope field schema, so static types follow the validators. */
type FieldOf<K extends keyof typeof envelopeFields> = z.output<
  (typeof envelopeFields)[K]
>;

type CurrentVersionOf<D extends EventTypeDefinition> =
  D["versions"] extends readonly [
    ...unknown[],
    infer Last extends VersionDefinition,
  ]
    ? Last
    : VersionDefinition;

type RequiredOf<D extends EventTypeDefinition> =
  D["envelope"]["requires"][number];

type ActorKindOf<D extends EventTypeDefinition> = D["envelope"] extends {
  actorKinds: readonly (infer K)[];
}
  ? K
  : ActorKind;

/** The written form of the current version of a type. */
export type WrittenEventOf<D extends EventTypeDefinition> = Simplify<
  {
    id: FieldOf<"id">;
    type: D["type"];
    version: CurrentVersionOf<D>["version"];
    time: FieldOf<"time">;
    producer: D["owners"][number];
    actor: { kind: ActorKindOf<D>; id: FieldOf<"actorId"> };
  } & { [K in RequiredOf<D>]: FieldOf<K> } & {
    [K in Exclude<OptionalEnvelopeField, RequiredOf<D>>]?: FieldOf<K>;
  } & { payload: z.output<CurrentVersionOf<D>["payload"]> }
>;

/** The read form of the current version of a type: the written form plus `order`. */
export type ReadEventOf<D extends EventTypeDefinition> = Simplify<
  { order: FieldOf<"order"> } & WrittenEventOf<D>
>;
