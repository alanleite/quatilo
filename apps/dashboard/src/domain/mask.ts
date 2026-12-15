// Hides what looks like a secret before the page shows it: string values under
// a secret-like key, and secret-like text anywhere.

export const hidden = "•••";

const secretKey =
  /secret|token|passw|pwd|api[-_]?key|access[-_]?key|private[-_]?key|credential|authorization|^auth$|cookie|bearer|signature|dsn/i;

const secretText: readonly (readonly [RegExp, string])[] = [
  [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
    `${hidden}private key${hidden}`,
  ],
  [/\bsk-[A-Za-z0-9_-]{12,}/g, `sk-${hidden}`],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, `Bearer ${hidden}`],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, `gh_${hidden}`],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, `github_pat_${hidden}`],
  [/\bAKIA[0-9A-Z]{16}\b/g, `AKIA${hidden}`],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, `AIza${hidden}`],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, `xox${hidden}`],
  [
    /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g,
    `${hidden}jwt${hidden}`,
  ],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s/]+@/gi, `$1${hidden}@`],
  [
    /(\b[A-Za-z0-9_]*(?:api[-_]?key|apikey|token|secret|password|passwd)[A-Za-z0-9_]*["']?\s*[=:]\s*["']?)[^\s"',;}]{4,}/gi,
    `$1${hidden}`,
  ],
];

/** Whether a key or column name says its value is a secret. */
export const isSecretName = (name: string): boolean => secretKey.test(name);

export const maskText = (text: string): string =>
  secretText.reduce(
    (masked, [pattern, replacement]) => masked.replace(pattern, replacement),
    text,
  );

/**
 * A copy of `value` with secrets hidden: every string under a secret-like key,
 * at any depth below it, and secret-like text anywhere; numbers, booleans and
 * null stay.
 */
export function mask(value: unknown, key = "", secret = false): unknown {
  const below = secret || (key !== "" && secretKey.test(key));
  if (typeof value === "string") return below ? hidden : maskText(value);
  if (Array.isArray(value)) return value.map((item) => mask(item, "", below));
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => [
        name,
        mask(item, name, below),
      ]),
    );
  return value;
}
