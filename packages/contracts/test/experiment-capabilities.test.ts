import { expect, test } from "bun:test";
import { capabilityRequests, capabilityResponses } from "../src/index";

test("experiment contracts reject empty, duplicate and missing configuration", () => {
  const valid = {
    experiment: "checkout",
    operationId: "operation",
    variants: ["control", "candidate"],
  };
  expect(
    capabilityRequests.experiments.configure.safeParse(valid).success,
  ).toBe(true);
  for (const invalid of [
    { ...valid, experiment: "" },
    { ...valid, operationId: "" },
    { ...valid, variants: ["same", "same"] },
    { ...valid, variants: ["only"] },
  ]) {
    expect(
      capabilityRequests.experiments.configure.safeParse(invalid).success,
    ).toBe(false);
  }
  expect(
    capabilityRequests.experiments.assign.safeParse({
      experiment: "checkout",
      subject: "",
      variants: valid.variants,
    }).success,
  ).toBe(false);
  expect(
    capabilityResponses.experiments.safeParse({
      experiment: "checkout",
      subject: "person",
      variant: "control",
      state: "applied",
      observedAt: "2026-12-12T00:00:00Z",
    }).success,
  ).toBe(false);
});
