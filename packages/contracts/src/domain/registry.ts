import { z } from "zod";
import type { Converter, EventKind, EventTypeDefinition } from "./define";
import {
  type ActorKind,
  actorKinds,
  type EnvelopeForm,
  envelopeShape,
  type OptionalEnvelopeField,
  type Producer,
} from "./envelope";

export interface RegisteredVersion {
  version: number;
  payload: z.ZodObject;
  /** Strict envelope without `payload`, per form. */
  envelope: Record<EnvelopeForm, z.ZodObject>;
  /** Strict full event (envelope and payload), per form. */
  event: Record<EnvelopeForm, z.ZodObject>;
}

export interface RegisteredType {
  type: string;
  kind: EventKind;
  owners: readonly Producer[];
  actorKinds: readonly ActorKind[];
  requires: readonly OptionalEnvelopeField[];
  currentVersion: number;
  versions: ReadonlyMap<number, RegisteredVersion>;
  converters: ReadonlyMap<number, Converter>;
}

export interface Registry {
  types: ReadonlyMap<string, RegisteredType>;
}

/** One value per envelope form. */
function byForm<T>(make: (form: EnvelopeForm) => T): Record<EnvelopeForm, T> {
  return { written: make("written"), read: make("read") };
}

function registerType(definition: EventTypeDefinition): RegisteredType {
  const { type } = definition;
  if (definition.versions.length === 0)
    throw new Error(`event type ${type} has no versions`);
  if (
    definition.owners.length === 0 ||
    new Set(definition.owners).size !== definition.owners.length
  )
    throw new Error(`event type ${type} must list its owners once each`);
  const allowedActorKinds = definition.envelope.actorKinds ?? actorKinds;
  const versions = new Map(
    definition.versions.map((entry, index): [number, RegisteredVersion] => {
      const expected = index + 1;
      if (entry.version !== expected)
        throw new Error(
          `event type ${type} must list versions 1 to N in order: expected version ${expected}, found ${entry.version}`,
        );
      const rules = {
        type,
        version: entry.version,
        owners: definition.owners,
        actorKinds: allowedActorKinds,
        requires: definition.envelope.requires,
      };
      const shapes = byForm((form) => envelopeShape(rules, form));
      return [
        entry.version,
        {
          version: entry.version,
          payload: entry.payload,
          envelope: byForm((form) => z.strictObject(shapes[form])),
          event: byForm((form) =>
            z
              .strictObject({ ...shapes[form], payload: entry.payload })
              .meta({ title: `${type} v${entry.version}` }),
          ),
        },
      ];
    }),
  );
  const currentVersion = definition.versions.length;
  const converters = new Map(
    Array.from(
      { length: currentVersion - 1 },
      (_, index): [number, Converter] => {
        const version = index + 1;
        const converter = Object.hasOwn(definition.converters, version)
          ? definition.converters[version]
          : undefined;
        if (typeof converter !== "function")
          throw new Error(
            `event type ${type} has no converter from version ${version} to version ${version + 1}`,
          );
        return [version, converter];
      },
    ),
  );
  return {
    type,
    kind: definition.kind,
    owners: definition.owners,
    actorKinds: allowedActorKinds,
    requires: definition.envelope.requires,
    currentVersion,
    versions,
    converters,
  };
}

/**
 * Builds a registry and checks it: versions run 1..N, every version below
 * the current one has a converter, and no type appears twice.
 */
export function createRegistry(
  definitions: readonly EventTypeDefinition[],
): Registry {
  const types = new Map(
    definitions.map((definition, index): [string, RegisteredType] => {
      const first = definitions.findIndex(
        (other) => other.type === definition.type,
      );
      if (first !== index)
        throw new Error(`event type ${definition.type} is registered twice`);
      return [definition.type, registerType(definition)];
    }),
  );
  return { types };
}
