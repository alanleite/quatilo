import { expect, test } from "bun:test";
import { alertMessageDigest } from "../../src/adapters/alert-message-digest.ts";
import { alertOperationId } from "../../src/domain/alert-operation.ts";

test("message digest and replay yield stable content-bound operation ids", () => {
  const fact = { alertId: "alert", message: "first" };
  expect(alertMessageDigest(fact.message)).toBe(
    "de5f2cbf4c10a0d146f2a671aac363e8640fefc469ad42ac25364f19e4bc194f",
  );
  const operation = alertOperationId(
    fact.alertId,
    alertMessageDigest(fact.message),
  );
  expect(alertOperationId(fact.alertId, alertMessageDigest(fact.message))).toBe(
    operation,
  );
  expect(
    alertOperationId(fact.alertId, alertMessageDigest("different")),
  ).not.toBe(operation);
});
