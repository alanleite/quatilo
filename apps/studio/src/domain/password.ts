// The rule a local account's password follows, the one place it lives
// (specs/010-user-password/spec.md, FR-006).

export const passwordLength = { min: 8, max: 1024 } as const;

/** Why the password is refused, or null when it follows the rule. */
export const passwordProblem = (password: string): string | null =>
  password.length < passwordLength.min || password.length > passwordLength.max
    ? `the password needs ${passwordLength.min} to ${passwordLength.max} characters`
    : null;

/**
 * What was typed so far at a hidden prompt, with the next text from the
 * terminal: Enter gives the password, Ctrl-C or Ctrl-D leaves the prompt
 * (null), and Backspace removes the last character.
 */
export function typePassword(
  typed: string,
  text: string,
): Readonly<{ typed: string }> | Readonly<{ password: string | null }> {
  let characters = Array.from(typed);
  for (const character of text) {
    if (character === "\r" || character === "\n")
      return { password: characters.join("") };
    if (character === "\u0003" || character === "\u0004")
      return { password: null };
    characters =
      character === "\u007f" || character === "\b"
        ? characters.slice(0, -1)
        : [...characters, character];
  }
  return { typed: characters.join("") };
}
