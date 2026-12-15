import { expect, test } from "bun:test";
import { compileTarget, imageTag } from "../synthetic-session/image.ts";

test("selects the pinned Linux image's Bun target", () => {
  expect(compileTarget("arm64")).toBe("bun-linux-arm64-musl");
  expect(compileTarget("amd64")).toBe("bun-linux-x64-musl");
  expect(() => compileTarget("unknown")).toThrow();
});

test("the test image changes when its provider source changes", () => {
  const first = imageTag(["provider", "entry"]);
  expect(first).toBe(imageTag(["provider", "entry"]));
  expect(first).not.toBe(imageTag(["provider changed", "entry"]));
});
