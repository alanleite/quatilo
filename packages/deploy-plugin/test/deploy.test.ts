import { expect, test } from "bun:test";
import { decide } from "../src/domain/deploy.ts";

test("duplicate deploy cannot append another effect and another target is unknown", () => {
  const target = {
    service: "shop",
    environment: "stage",
    version: "v1",
    operationId: "one",
  };
  const first = decide([], "deploy", target);
  const duplicate = decide(first.state, "deploy", target);
  expect(duplicate.state).toHaveLength(1);
  expect(
    decide(first.state, "observe", { ...target, environment: "prod" }).outcome,
  ).toBe("unknown");
});
