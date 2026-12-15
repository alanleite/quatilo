import { expect, test } from "bun:test";
import {
  alertOperationId,
  launchAlertOperationId,
} from "../src/domain/alert-operation.ts";

test("alert operation identity is deterministic and binds the alert and content digest", () => {
  const original = alertOperationId("alert", "digest-a");
  expect(alertOperationId("alert", "digest-a")).toBe(original);
  expect(alertOperationId("alert", "digest-b")).not.toBe(original);
  expect(alertOperationId("other", "digest-a")).not.toBe(original);
  expect(alertOperationId('a","b', "c")).not.toBe(
    alertOperationId("a", 'b","c'),
  );
});

test("launch alert identity separates launches and reasons without losing content binding", () => {
  const original = launchAlertOperationId(
    "launch-a",
    "stage-10",
    "alert",
    "digest",
  );
  expect(
    launchAlertOperationId("launch-b", "stage-10", "alert", "digest"),
  ).not.toBe(original);
  expect(
    launchAlertOperationId("launch-a", "stage-100", "alert", "digest"),
  ).not.toBe(original);
  expect(
    launchAlertOperationId("launch-a", "stage-10", "alert", "other"),
  ).not.toBe(original);
});
