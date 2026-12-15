# Studio HTTP and Workspace Contract

## Catalog values

`components.<name>.value` still names a declared prop. The value prop may use `schema` in place of `type`; other props keep their existing declarations.

```yaml
components:
  point:
    description: A point in three dimensions.
    value: value
    props:
      label: { type: string, required: true }
      value:
        schema:
          type: array
          items: { type: number }
          minItems: 3
          maxItems: 3
```

Use the structure of JSON Schema 2020-12. The optional root `$schema` is `https://json-schema.org/draft/2020-12/schema`. A schema is a boolean, a typed object as described below, or a standalone `enum` or `const` of scalar literals without `type` or other constraints.

- `string`: `minLength`, `maxLength`.
- `integer` (within the safe JSON integer range) or `number`: `minimum`, `maximum`.
- `boolean` or `null`: no additional options.
- `object`: `properties` (except `__proto__`), `required` (names declared properties), `additionalProperties` (boolean; default `true`).
- `array`: `items`, `minItems`, `maxItems`.

Unlisted keywords, including references and annotations, and arrays of `type` are unsupported. Schemas have a 16 KiB limit and their values a 64 KiB limit in serialized UTF-8; both have a maximum nesting depth of 16. Null to the input operation clears the input even when the schema permits it. AI may omit an optional value. If it supplies one, Studio validates and records it even if it is empty. Required values still use the usual nonempty rule.

Studio validates without rewriting values. It refuses NUL characters and unpaired surrogates in JSON strings and object keys of schemas and their values because these cannot be stored in PostgreSQL JSONB. In a reaction, a nonempty structured input is included as saved: absent, null, an empty string and an empty array are empty; zero, false and an empty object are values.

## Comment

`POST /flow-runs/{id}/steps/{step}/comments` keeps `version`, `field` and `text`; add optional `anchor: { data: <object>, file?: <version-relative path> }`. The limit is 4,096 UTF-8 bytes of `JSON.stringify(data)` after parsing, not the raw request size. Studio rejects malformed requests and absent file targets, and keeps the existing refusal for writes to a stale or non-writable version. A successful response still returns the comment ID.

NUL characters and unpaired surrogates in the anchor's strings or keys are refused before storage, as they are in [comment text](../../007-studio/contracts/api.md).

The step's current and historical comments, and earlier-version comments in revision round requests, include `anchor` when present. Clients that omit the anchor produce the same unanchored request and representation.

## Static preview

Studio Web retrieves bytes through `GET /flow-runs/{id}/steps/{step}/versions/{n}/files/{path}` under the signed-in person's authorization. The app uses the version's file list and fetches the exact path for that field. A browser not showing the component still has the field's data and comment text.
