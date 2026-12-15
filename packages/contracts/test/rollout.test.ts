import { describe, expect, test } from "bun:test";
import { parseRollout, type Rollout, rolloutSchema } from "../src/index";

const document = (): Extract<Rollout, { minimumWindowDays: number }> => ({
  version: 1,
  area: "checkout",
  service: "api",
  environment: "production",
  flag: "checkout-v2",
  experiment: {
    name: "checkout-v2",
    variants: ["control", "treatment"],
    allocations: [50, 50],
    treatment: "treatment",
  },
  productMetric: {
    name: "completed",
    minimumSample: 1000,
    anomalyRules: ["sample-imbalance"],
  },
  protectionMetrics: [
    {
      name: "errors",
      worseWhen: "higher",
      absoluteLimit: 0.01,
      minimumSample: 1000,
      anomalyRules: ["sample-imbalance"],
    },
  ],
  minimumWindowDays: 7,
  checkEveryHours: 24,
  decisionCriteria: "No protection breach",
  irreversibleEffects: [{ description: "Email sent", responsible: "team" }],
});

const valid = (value: unknown) => rolloutSchema.safeParse(value).success;

describe("rollout v1", () => {
  test("accepts a complete minute pair and rejects mixed, partial or invalid durations", () => {
    const { minimumWindowDays, checkEveryHours, ...fields } = document();
    const minutes = { minimumWindowMinutes: 10, checkEveryMinutes: 2 };
    const encode = (value: unknown) =>
      new TextEncoder().encode(JSON.stringify(value));
    expect(parseRollout(encode({ ...fields, ...minutes }))).toEqual({
      success: true,
      data: { ...fields, ...minutes },
    });
    expect(
      valid({ ...fields, ...minutes, minimumWindowDays, checkEveryHours }),
    ).toBe(false);
    expect(valid({ ...fields, minimumWindowDays, checkEveryMinutes: 2 })).toBe(
      false,
    );
    expect(valid({ ...fields, minimumWindowMinutes: 10 })).toBe(false);
    for (const key of ["minimumWindowMinutes", "checkEveryMinutes"] as const)
      for (const value of [0, -1, 0.5, "2"])
        expect(valid({ ...fields, ...minutes, [key]: value })).toBe(false);
  });

  test("accepts the document and explicit empty rules and effects, zero limits and samples", () => {
    const value = document();
    expect(valid(value)).toBe(true);
    expect(
      valid({
        ...value,
        productMetric: {
          ...value.productMetric,
          minimumSample: 0,
          anomalyRules: [],
        },
        protectionMetrics: [
          {
            ...value.protectionMetrics[0],
            minimumSample: 0,
            absoluteLimit: 0,
            worseWhen: "lower",
            anomalyRules: [],
          },
        ],
        irreversibleEffects: [],
        minimumWindowDays: 1,
        checkEveryHours: 100,
      }),
    ).toBe(true);
  });

  test("requires exactly all properties at every object level", () => {
    const value = document();
    for (const key of Object.keys(value)) {
      const copy: Record<string, unknown> = { ...value };
      delete copy[key];
      expect(valid(copy)).toBe(false);
    }
    for (const key of ["experiment", "productMetric"] as const) {
      for (const field of Object.keys(value[key])) {
        const nested: Record<string, unknown> = { ...value[key] };
        delete nested[field];
        expect(valid({ ...value, [key]: nested })).toBe(false);
      }
      expect(valid({ ...value, [key]: { ...value[key], extra: true } })).toBe(
        false,
      );
    }
    for (const key of ["protectionMetrics", "irreversibleEffects"] as const) {
      const item = value[key][0];
      for (const field of Object.keys(item)) {
        const nested: Record<string, unknown> = { ...item };
        delete nested[field];
        expect(valid({ ...value, [key]: [nested] })).toBe(false);
      }
      expect(valid({ ...value, [key]: [{ ...item, extra: true }] })).toBe(
        false,
      );
    }
    expect(valid({ ...value, extra: true })).toBe(false);
    expect(valid(null)).toBe(false);
    expect(valid([])).toBe(false);
  });

  test("enforces version, safe names and nonempty strings", () => {
    const value = document();
    expect(valid({ ...value, version: 2 })).toBe(false);
    for (const key of ["area", "service"] as const)
      for (const name of ["", "Bad", "../api", "-api", "x".repeat(65)])
        expect(valid({ ...value, [key]: name })).toBe(false);
    for (const key of ["environment", "flag", "decisionCriteria"] as const)
      expect(valid({ ...value, [key]: "" })).toBe(false);
    expect(
      valid({ ...value, experiment: { ...value.experiment, name: "" } }),
    ).toBe(false);
    expect(
      valid({ ...value, productMetric: { ...value.productMetric, name: "" } }),
    ).toBe(false);
    expect(
      valid({
        ...value,
        protectionMetrics: [{ ...value.protectionMetrics[0], name: "" }],
      }),
    ).toBe(false);
    for (const key of ["description", "responsible"] as const)
      expect(
        valid({
          ...value,
          irreversibleEffects: [{ ...value.irreversibleEffects[0], [key]: "" }],
        }),
      ).toBe(false);
  });

  test("requires a distinct fixed pair with positive integer allocations and treatment second", () => {
    const value = document();
    for (const experiment of [
      { ...value.experiment, variants: ["control"] },
      { ...value.experiment, variants: ["control", "control"] },
      { ...value.experiment, variants: ["", "treatment"] },
      { ...value.experiment, variants: ["control", "treatment", "other"] },
      { ...value.experiment, allocations: [50] },
      { ...value.experiment, allocations: [50, 50, 0] },
      { ...value.experiment, allocations: [0, 100] },
      { ...value.experiment, allocations: [101, -1] },
      { ...value.experiment, allocations: [50.5, 49.5] },
      { ...value.experiment, allocations: [40, 50] },
      { ...value.experiment, treatment: "control" },
      { ...value.experiment, treatment: "" },
    ])
      expect(valid({ ...value, experiment })).toBe(false);
    expect(
      valid({
        ...value,
        experiment: { ...value.experiment, allocations: [1, 99] },
      }),
    ).toBe(true);
  });

  test("requires unique metric names and unique nonempty rules within each metric", () => {
    const value = document();
    const protection = value.protectionMetrics[0];
    expect(valid({ ...value, protectionMetrics: [] })).toBe(false);
    expect(
      valid({
        ...value,
        protectionMetrics: [{ ...protection, name: value.productMetric.name }],
      }),
    ).toBe(false);
    expect(
      valid({ ...value, protectionMetrics: [protection, protection] }),
    ).toBe(false);
    for (const rules of [[""], ["same", "same"]]) {
      expect(
        valid({
          ...value,
          productMetric: { ...value.productMetric, anomalyRules: rules },
        }),
      ).toBe(false);
      expect(
        valid({
          ...value,
          protectionMetrics: [{ ...protection, anomalyRules: rules }],
        }),
      ).toBe(false);
    }
  });

  test("checks numeric bounds and protection direction", () => {
    const value = document();
    const protection = value.protectionMetrics[0];
    for (const sample of [-1, 0.5, Infinity, NaN]) {
      expect(
        valid({
          ...value,
          productMetric: { ...value.productMetric, minimumSample: sample },
        }),
      ).toBe(false);
      expect(
        valid({
          ...value,
          protectionMetrics: [{ ...protection, minimumSample: sample }],
        }),
      ).toBe(false);
    }
    for (const absoluteLimit of [-1, Infinity, -Infinity, NaN])
      expect(
        valid({
          ...value,
          protectionMetrics: [{ ...protection, absoluteLimit }],
        }),
      ).toBe(false);
    expect(
      valid({
        ...value,
        protectionMetrics: [{ ...protection, worseWhen: "equal" }],
      }),
    ).toBe(false);
    for (const key of ["minimumWindowDays", "checkEveryHours"] as const)
      for (const number of [0, -1, 1.5, Infinity, NaN])
        expect(valid({ ...value, [key]: number })).toBe(false);
  });

  test("parses valid UTF-8 JSON and refuses malformed UTF-8, JSON and invalid documents", () => {
    const value = document();
    const encode = (text: string) => new TextEncoder().encode(text);
    const parsed = parseRollout(encode(JSON.stringify(value)));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toEqual(value);
    for (const bytes of [
      encode(""),
      encode("{"),
      encode("null"),
      encode(JSON.stringify({ ...value, version: 2 })),
      new Uint8Array([0xff]),
      new Uint8Array([...encode('{"name":"'), 0xff, ...encode('"}')]),
    ])
      expect(parseRollout(bytes).success).toBe(false);
  });
});
