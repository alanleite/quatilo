import { z } from "zod";

/**
 * An artifact tag: free text in its normal form, lowercase letters, digits,
 * `-` and `:`, starting with a letter or a digit, at most 32 characters, such
 * as `hotfix` or `long-term-plan`. Tags are not registered anywhere: the
 * text is the tag. Only a flow's definition applies or removes one
 * (docs/product/workspace.md, "Flows"; specs/109-artifact-tags).
 */
export const tagMaxLength = 32;

export const tagPattern = /^[a-z0-9][a-z0-9:-]{0,31}$/;

export const tag = z
  .string()
  .regex(
    tagPattern,
    `must be lowercase letters, digits, "-" and ":", starting with a letter or a digit, at most ${tagMaxLength} characters`,
  );

/** Whether `text` is a tag in its normal form. */
export const isTag = (text: string): boolean => tagPattern.test(text);
