// A comment being written: it stays, with its text, until Studio accepts it,
// so a refused comment is never lost.

import type { CommentAnchor } from "./api.ts";

/** Studio refuses a comment longer than this (specs/007-studio/contracts/api.md). */
export const maxCommentLength = 10_000;

export type Composer = Readonly<{
  open: boolean;
  text: string;
  sending: boolean;
  version?: number | null;
  anchor?: CommentAnchor;
}>;

export const closedComposer: Composer = {
  open: false,
  text: "",
  sending: false,
};

/** The composer once Studio answered: closed and empty when accepted, as it was otherwise. */
export const composerAfter = (
  accepted: boolean,
  composer: Composer,
): Composer => (accepted ? closedComposer : { ...composer, sending: false });

/** Why the text cannot be sent yet, or null. */
export function commentProblem(text: string): string | null {
  if (text.trim() === "") return "Write the comment first.";
  return text.trim().length > maxCommentLength
    ? `A comment has at most ${maxCommentLength} characters.`
    : null;
}
