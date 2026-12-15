// The Studio API's OpenAPI document (apps/studio/openapi.yaml) and the checks
// the tests run against it: which routes it lists, and whether a value matches
// one of its schemas. An object schema with `properties` and no
// `additionalProperties` refuses other keys here, so every property Studio
// answers must be documented, while the document itself stays open to
// clients.
import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { matchRoute } from "../src/domain/api.ts";

type Schema = Readonly<Record<string, unknown>>;
type Operation = Readonly<{
  security?: readonly unknown[];
  parameters?: readonly Schema[];
  requestBody?: Schema;
  responses: Readonly<Record<string, Schema>>;
}>;
export type OpenApi = Readonly<{
  openapi: string;
  paths: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  components: Readonly<Record<string, Readonly<Record<string, Schema>>>>;
}>;

export const methods = ["get", "put", "post", "delete", "patch"] as const;

export const openApi = load(
  readFileSync(new URL("../openapi.yaml", import.meta.url), "utf8"),
) as OpenApi;

/** The method and path of every operation the document lists. */
export const documentedRoutes = (document: OpenApi) =>
  Object.entries(document.paths).flatMap(([path, item]) =>
    methods
      .filter((method) => item[method] !== undefined)
      .map((method) => `${method.toUpperCase()} ${path}`),
  );

/** The routes one list has and the other lacks. */
export function routeDifferences(
  served: readonly Readonly<{ method: string; path: string }>[],
  document: OpenApi,
) {
  const listed = new Set(documentedRoutes(document));
  const routes = new Set(served.map(({ method, path }) => `${method} ${path}`));
  return {
    undocumented: [...routes].filter((route) => !listed.has(route)),
    notServed: [...listed].filter((route) => !routes.has(route)),
  };
}

/** What `#/a/b` points to in the document. */
export function resolve(document: OpenApi, ref: string): Schema {
  const found = ref
    .replace(/^#\//, "")
    .split("/")
    .reduce<unknown>(
      (at, key) => (at as Record<string, unknown> | undefined)?.[key],
      document,
    );
  if (found === undefined) throw new Error(`no ${ref} in the document`);
  return found as Schema;
}

const typeOf = (value: unknown): string =>
  value === null
    ? "null"
    : Array.isArray(value)
      ? "array"
      : typeof value === "number"
        ? Number.isInteger(value)
          ? "integer"
          : "number"
        : typeof value;

const fitsType = (value: unknown, type: string) => {
  const actual = typeOf(value);
  return actual === type || (type === "number" && actual === "integer");
};

const formats: Readonly<Record<string, (value: string) => boolean>> = {
  uuid: (value) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    ),
  "date-time": (value) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(
      value,
    ) && !Number.isNaN(Date.parse(value)),
};

/** Why `value` does not match `schema`, empty when it does. */
/** The schema keywords the checker enforces or may ignore as annotations. */
const keywords = new Set([
  "$ref",
  "oneOf",
  "anyOf",
  "type",
  "enum",
  "const",
  "minimum",
  "maximum",
  "minLength",
  "maxLength",
  "pattern",
  "format",
  "minItems",
  "maxItems",
  "items",
  "properties",
  "required",
  "additionalProperties",
  "description",
  "default",
  "contentMediaType",
]);

export function problemsOf(
  document: OpenApi,
  value: unknown,
  schema: Schema,
  at = "$",
): string[] {
  const unknown = Object.keys(schema).filter((key) => !keywords.has(key));
  if (unknown.length > 0)
    throw new Error(`the checker does not support ${unknown.join(", ")}`);
  if (typeof schema.$ref === "string")
    return problemsOf(document, value, resolve(document, schema.$ref), at);
  if (Array.isArray(schema.oneOf)) {
    const passing = (schema.oneOf as Schema[]).filter(
      (option) => problemsOf(document, value, option, at).length === 0,
    ).length;
    if (passing !== 1)
      return [
        `${at}: matches ${passing} of the oneOf options, not exactly one`,
      ];
  }
  if (Array.isArray(schema.anyOf)) {
    const passing = (schema.anyOf as Schema[]).some(
      (option) => problemsOf(document, value, option, at).length === 0,
    );
    if (!passing) return [`${at}: matches none of the anyOf options`];
  }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => fitsType(value, type as string)))
      return [`${at}: ${typeOf(value)} is not ${types.join(" or ")}`];
  }
  const problems: string[] = [];
  if (
    Array.isArray(schema.enum) &&
    !schema.enum.some((option) => option === value)
  )
    problems.push(`${at}: ${JSON.stringify(value)} is not in the enum`);
  if ("const" in schema && schema.const !== value)
    problems.push(`${at}: ${JSON.stringify(value)} is not ${schema.const}`);
  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum)
      problems.push(`${at}: ${value} is below ${schema.minimum}`);
    if (typeof schema.maximum === "number" && value > schema.maximum)
      problems.push(`${at}: ${value} is above ${schema.maximum}`);
  }
  if (typeof value === "string") {
    if (typeof schema.minLength === "number" && value.length < schema.minLength)
      problems.push(`${at}: shorter than ${schema.minLength}`);
    if (typeof schema.maxLength === "number" && value.length > schema.maxLength)
      problems.push(`${at}: longer than ${schema.maxLength}`);
    if (
      typeof schema.pattern === "string" &&
      !new RegExp(schema.pattern).test(value)
    )
      problems.push(`${at}: does not match ${schema.pattern}`);
    const format = formats[schema.format as string];
    if (format !== undefined && !format(value))
      problems.push(
        `${at}: ${JSON.stringify(value)} is not a ${schema.format}`,
      );
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems)
      problems.push(`${at}: fewer than ${schema.minItems} items`);
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems)
      problems.push(`${at}: more than ${schema.maxItems} items`);
    if (schema.items !== undefined)
      value.forEach((item, index) => {
        problems.push(
          ...problemsOf(
            document,
            item,
            schema.items as Schema,
            `${at}[${index}]`,
          ),
        );
      });
  }
  if (typeOf(value) === "object") {
    const object = value as Readonly<Record<string, unknown>>;
    const properties = (schema.properties ?? {}) as Readonly<
      Record<string, Schema>
    >;
    for (const key of (schema.required ?? []) as string[])
      if (!(key in object)) problems.push(`${at}: lacks ${key}`);
    for (const [key, item] of Object.entries(object)) {
      const declared = properties[key];
      if (declared !== undefined) {
        problems.push(...problemsOf(document, item, declared, `${at}.${key}`));
        continue;
      }
      const extra = schema.additionalProperties;
      if (extra === false || (extra === undefined && schema.properties))
        problems.push(`${at}: ${key} is not documented`);
      else if (typeof extra === "object" && extra !== null)
        problems.push(
          ...problemsOf(document, item, extra as Schema, `${at}.${key}`),
        );
    }
  }
  return problems;
}

export type Exchange = Readonly<{
  method: string;
  path: string;
  status: number;
  /** A JSON answer's body, none, an event stream or a file. */
  answer:
    | Readonly<{ kind: "json"; body: unknown }>
    | Readonly<{ kind: "empty" | "stream" }>
    | Readonly<{ kind: "file"; contentType: string }>;
  /** The JSON body the request sent, if any. */
  request?: unknown;
}>;

/** What a path no route matches may answer: a path that is not valid, no token, or no such operation. */
const unmatchedErrors: Readonly<Record<number, string>> = {
  400: "Error400",
  401: "Error401",
  404: "Error404",
};

const mediaType = (type: string) =>
  type.split(";")[0]?.trim().toLowerCase() ?? "";

/** Why an exchange with Studio does not match the document, empty when it does. */
export function exchangeProblems(
  document: OpenApi,
  exchange: Exchange,
): string[] {
  const where = `${exchange.method} ${exchange.path} ${exchange.status}`;
  const matched = matchRoute(exchange.method, exchange.path);
  if (matched === null) {
    const error = unmatchedErrors[exchange.status];
    return exchange.answer.kind === "json" && error !== undefined
      ? problemsOf(
          document,
          exchange.answer.body,
          { $ref: `#/components/schemas/${error}` },
          where,
        )
      : [`${where}: no documented route answers it`];
  }
  const operation = (
    document.paths[matched.route.path] as Readonly<Record<string, unknown>>
  )[exchange.method.toLowerCase()] as Operation | undefined;
  if (operation === undefined)
    return [`${where}: ${matched.route.path} is not documented`];
  const listed =
    operation.responses[String(exchange.status)] ??
    (exchange.status >= 500 ? operation.responses.default : undefined);
  if (listed === undefined) return [`${where}: the status is not documented`];
  const response =
    typeof listed.$ref === "string" ? resolve(document, listed.$ref) : listed;
  const content = (response.content ?? {}) as Readonly<
    Record<string, Readonly<{ schema?: Schema }>>
  >;
  const types = Object.keys(content);
  const problems: string[] = [];
  switch (exchange.answer.kind) {
    case "empty":
      if (types.length > 0) problems.push(`${where}: documented with a body`);
      break;
    case "stream":
      if (!types.includes("text/event-stream"))
        problems.push(`${where}: not documented as an event stream`);
      break;
    case "file": {
      const answered = mediaType(exchange.answer.contentType);
      if (!types.some((type) => mediaType(type) === answered))
        problems.push(
          `${where}: ${exchange.answer.contentType} is not a documented content type`,
        );
      break;
    }
    case "json": {
      const schema = content["application/json"]?.schema;
      if (schema === undefined)
        problems.push(`${where}: not documented as JSON`);
      else
        problems.push(
          ...problemsOf(document, exchange.answer.body, schema, where),
        );
    }
  }
  const requestSchema = (
    operation.requestBody?.content as
      | Readonly<Record<string, Readonly<{ schema?: Schema }>>>
      | undefined
  )?.["application/json"]?.schema;
  if (
    exchange.status < 300 &&
    exchange.request !== undefined &&
    requestSchema !== undefined
  )
    problems.push(
      ...problemsOf(
        document,
        exchange.request,
        requestSchema,
        `${where} request`,
      ),
    );
  return problems;
}
