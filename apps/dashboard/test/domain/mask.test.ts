import { describe, expect, test } from "bun:test";
import { hidden, mask, maskText } from "../../src/domain/mask.ts";

describe("mask", () => {
  test("hides string values under secret-like keys, at any depth", () => {
    const payload = {
      apiKey: "abc123",
      nested: [
        { password: "hunter2", authorization: "Basic xyz", name: "brief" },
      ],
      config: { OPENROUTER_API_KEY: "or-123456", client_secret: "s3cr3t" },
    };
    expect(mask(payload)).toEqual({
      apiKey: hidden,
      nested: [{ password: hidden, authorization: hidden, name: "brief" }],
      config: { OPENROUTER_API_KEY: hidden, client_secret: hidden },
    });
  });

  test("hides every string below a secret-like key, keeping its numbers", () => {
    expect(
      mask({
        credentials: { value: "hunter2", nested: ["s3cr3t"], expires: 3600 },
        tokens: ["abc", "def"],
        usage: { inputTokens: 1200 },
      }),
    ).toEqual({
      credentials: { value: hidden, nested: [hidden], expires: 3600 },
      tokens: [hidden, hidden],
      usage: { inputTokens: 1200 },
    });
  });

  test("keeps numbers, booleans, null and ordinary fields", () => {
    const payload = {
      inputTokens: 1200,
      sessionId: "ses_123",
      ok: true,
      hash: `sha256:${"a".repeat(64)}`,
      diagnostic: null,
    };
    expect(mask(payload)).toEqual(payload);
  });

  test("hides secret-like text in any string", () => {
    const text = [
      "key sk-or-v1-abcdefghijklmnop",
      "Authorization: Bearer abcdefgh12345678",
      "ghp_abcdefghijklmnopqrstuvwxyz0123",
      "AKIAABCDEFGHIJKLMNOP",
      "postgresql://quatilo:topsecret@db:5432/x",
      "OPENROUTER_API_KEY=or-live-123456",
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghij",
      "-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----",
    ].join("\n");
    const masked = maskText(text);
    for (const secret of [
      "abcdefghijklmnop",
      "abcdefgh12345678",
      "ghp_abcdefghijklmnopqrstuvwxyz0123",
      "AKIAABCDEFGHIJKLMNOP",
      "topsecret",
      "or-live-123456",
      "eyJzdWIiOiIxMjM0NTY3ODkwIn0",
      "MIIE",
    ])
      expect(masked).not.toContain(secret);
    expect(masked).toContain("postgresql://quatilo:");
  });

  test("leaves ordinary text alone", () => {
    const text = "run.finished: completed in 42 s, see spec.md";
    expect(maskText(text)).toBe(text);
  });

  test("never changes its input", () => {
    const payload = { token: "t-123456" };
    mask(payload);
    expect(payload.token).toBe("t-123456");
  });
});
