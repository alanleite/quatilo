import { expect, test } from "bun:test";
import {
  closedComposer,
  commentProblem,
  composerAfter,
  maxCommentLength,
} from "../../src/domain/composer.ts";

test("a refused comment keeps its text and its composer open; an accepted one closes it", () => {
  const sending = { open: true, text: "Which partner?", sending: true };
  expect(composerAfter(false, sending)).toEqual({
    open: true,
    text: "Which partner?",
    sending: false,
  });
  expect(composerAfter(true, sending)).toEqual(closedComposer);
});

test("an empty or too long comment is not sent", () => {
  expect(commentProblem("  ")).toBe("Write the comment first.");
  expect(commentProblem("x".repeat(maxCommentLength))).toBeNull();
  expect(commentProblem("x".repeat(maxCommentLength + 1))).toBe(
    "A comment has at most 10000 characters.",
  );
});
