import { z } from "zod";
import type { EnvelopeForm } from "./envelope";
import {
  identityOf,
  issuesFromZod,
  type Refusal,
  type RefusalCategory,
  type RefusalIssue,
  type ValidationResult,
} from "./refusal";
import type { RegisteredType, RegisteredVersion, Registry } from "./registry";

type RawEvent = Record<string, unknown>;

const versionSchema = z.int().positive();

function isPlainObject(value: unknown): value is RawEvent {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function refuse(
  category: RefusalCategory,
  input: RawEvent,
  issues: RefusalIssue[],
  conversion?: Refusal["conversion"],
): { ok: false; refusal: Refusal } {
  return {
    ok: false,
    refusal: {
      category,
      ...identityOf(input),
      issues,
      ...(conversion ? { conversion } : {}),
    },
  };
}

/** Validates the payload and the envelope of one registered version. */
function checkEvent(
  registered: RegisteredType,
  entry: RegisteredVersion,
  input: RawEvent,
  form: EnvelopeForm,
): ValidationResult<RawEvent> {
  const { payload, ...envelope } = input;
  const envelopeResult = entry.envelope[form].safeParse(envelope);
  if (!envelopeResult.success)
    return refuse(
      "invalid-envelope",
      input,
      issuesFromZod(envelopeResult.error),
    );
  if (!isPlainObject(payload))
    return refuse("invalid-payload", input, [
      { path: "payload", message: "payload must be an object" },
    ]);
  const payloadResult = entry.payload.safeParse(payload);
  if (!payloadResult.success)
    return refuse(
      "invalid-payload",
      input,
      issuesFromZod(payloadResult.error, "payload"),
    );
  if (form === "written" || entry.version === registered.currentVersion)
    return {
      ok: true,
      event: { ...envelopeResult.data, payload: payloadResult.data },
    };
  return convert(registered, entry.version, input, {
    envelope: envelopeResult.data,
    payload: payloadResult.data,
  });
}

/**
 * Converts a valid older event step by step to the current version. Each
 * converter's output must pass the next version's payload schema; every
 * envelope field other than `version` is kept.
 */
function convert(
  registered: RegisteredType,
  from: number,
  input: RawEvent,
  valid: { envelope: RawEvent; payload: unknown },
): ValidationResult<RawEvent> {
  let payload = valid.payload;
  for (let version = from; version < registered.currentVersion; version++) {
    const step = { from: version, to: version + 1 };
    const converter = registered.converters.get(version);
    const next = registered.versions.get(version + 1);
    if (!converter || !next)
      return refuse(
        "invalid-payload",
        input,
        [{ path: "payload", message: "no converter for this step" }],
        step,
      );
    let output: unknown;
    try {
      output = converter(payload);
    } catch (error) {
      const reason = Error.isError(error) ? error.message : String(error);
      return refuse(
        "invalid-payload",
        input,
        [
          {
            path: "payload",
            message: `converter from version ${step.from} to ${step.to} failed: ${reason}`,
          },
        ],
        step,
      );
    }
    const result = next.payload.safeParse(output);
    if (!result.success)
      return refuse(
        "invalid-payload",
        input,
        issuesFromZod(result.error, "payload"),
        step,
      );
    payload = result.data;
  }
  return {
    ok: true,
    event: {
      ...valid.envelope,
      version: registered.currentVersion,
      payload,
    },
  };
}

function validate(
  registry: Registry,
  input: unknown,
  form: EnvelopeForm,
): ValidationResult<RawEvent> {
  if (!isPlainObject(input))
    return {
      ok: false,
      refusal: {
        category: "invalid-envelope",
        issues: [{ path: "", message: "an event must be an object" }],
      },
    };
  if (typeof input.type !== "string")
    return refuse("invalid-envelope", input, [
      { path: "type", message: "type must be a string" },
    ]);
  const registered = registry.types.get(input.type);
  if (!registered)
    return refuse("unknown-type", input, [
      { path: "type", message: `unknown event type "${input.type}"` },
    ]);
  const version = versionSchema.safeParse(input.version);
  if (!version.success)
    return refuse("invalid-envelope", input, [
      { path: "version", message: "version must be a positive integer" },
    ]);
  const entry = registered.versions.get(version.data);
  if (!entry)
    return refuse("unknown-version", input, [
      {
        path: "version",
        message: `unknown version ${version.data} of event type "${registered.type}"`,
      },
    ]);
  if (form === "written" && entry.version !== registered.currentVersion)
    return refuse("invalid-envelope", input, [
      {
        path: "version",
        message: `only the current version ${registered.currentVersion} of "${registered.type}" can be written`,
      },
    ]);
  return checkEvent(registered, entry, input, form);
}

/** Validates a stored event and returns it in the current version of its type. */
export function readEventWith(
  registry: Registry,
  input: unknown,
): ValidationResult<RawEvent> {
  return validate(registry, input, "read");
}

/** Validates an event before it is written: the written form of the current version only. */
export function validateEventForWriteWith(
  registry: Registry,
  input: unknown,
): ValidationResult<RawEvent> {
  return validate(registry, input, "written");
}
