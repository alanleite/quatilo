import { z } from "zod";
import { fitsJsonBytes, isObject, storableJson } from "./json.ts";

const dialect = "https://json-schema.org/draft/2020-12/schema";
const depthLimit = 16;
const length = z.int().nonnegative().optional();
const literal = z.union([z.string(), z.boolean(), z.number(), z.null()]);

type Schema = Parameters<typeof z.fromJSONSchema>[0];

const schemaNode: z.ZodType<unknown> = z.lazy(() =>
  z.union([
    z.boolean(),
    z.strictObject({ const: literal }),
    z.strictObject({ enum: z.array(literal).min(1) }),
    z.strictObject({ type: z.enum(["boolean", "null"]) }),
    z.strictObject({
      type: z.literal("string"),
      minLength: length,
      maxLength: length,
    }),
    z.strictObject({
      type: z.enum(["number", "integer"]),
      minimum: z.number().optional(),
      maximum: z.number().optional(),
    }),
    z.strictObject({
      type: z.literal("array"),
      items: schemaNode.optional(),
      minItems: length,
      maxItems: length,
    }),
    z
      .strictObject({
        type: z.literal("object"),
        properties: z.record(z.string(), schemaNode).optional(),
        required: z.array(z.string()).optional(),
        additionalProperties: z.boolean().optional(),
      })
      .refine(
        ({ properties = {}, required = [] }) =>
          new Set(required).size === required.length &&
          required.every((key) => Object.hasOwn(properties, key)),
        "required must list distinct declared properties",
      ),
  ]),
);

function excludesReservedProperty(value: unknown): boolean {
  if (!isObject(value)) return true;
  const properties = value.properties;
  return (
    (!isObject(properties) ||
      (!Object.hasOwn(properties, "__proto__") &&
        Object.values(properties).every(excludesReservedProperty))) &&
    excludesReservedProperty(value.items)
  );
}

function withArrayItems(schema: Schema): Schema {
  if (typeof schema === "boolean") return schema;
  if (schema.type === "array" && !Array.isArray(schema.items))
    return { ...schema, items: withArrayItems(schema.items ?? true) };
  if (schema.properties === undefined) return schema;
  return {
    ...schema,
    properties: Object.fromEntries(
      Object.entries(schema.properties).map(([key, property]) => [
        key,
        withArrayItems(property),
      ]),
    ),
  };
}

export const catalogValueSchema = z.custom<Schema>((value) => {
  if (!storableJson(value, depthLimit) || !fitsJsonBytes(value, 16 * 1024))
    return false;
  const { $schema, ...body } = isObject(value) ? value : {};
  if ($schema !== undefined && $schema !== dialect) return false;
  const node = isObject(value) ? body : value;
  if (!excludesReservedProperty(node) || !schemaNode.safeParse(node).success)
    return false;
  try {
    z.fromJSONSchema(withArrayItems(value as Schema));
    return true;
  } catch {
    return false;
  }
}, "must be a supported, self-contained JSON Schema (2020-12)");

function ownJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ownJson);
  if (!isObject(value)) return value;
  return Object.create(
    null,
    Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        { value: ownJson(item), enumerable: true },
      ]),
    ),
  );
}

export function schemaValueProblems(
  schema: Schema,
  value: unknown,
  at: string,
): string[] {
  if (!storableJson(value, depthLimit) || !fitsJsonBytes(value, 64 * 1024))
    return [`${at}: must be storable JSON within 64 KiB and depth 16`];
  const checked = z
    .fromJSONSchema(withArrayItems(schema))
    .safeParse(ownJson(value));
  return checked.success
    ? []
    : checked.error.issues.map(
        (issue) =>
          `${[at, ...issue.path.map(String)].join(".")}: ${issue.message}`,
      );
}

export function schemaIsString(schema: Schema): boolean {
  return isObject(schema) && schema.type === "string";
}

export type SchemaValueType = Readonly<{ schema: Schema }>;
