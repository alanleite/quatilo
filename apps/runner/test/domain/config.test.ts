import { describe, expect, test } from "bun:test";
import { safeNamePattern } from "@quatilo/contracts";
import { isConfigRefused, validateConfig } from "../../src/domain/config.ts";
import { containerName, runName } from "../../src/domain/names.ts";

const isSafeName = (value: string): boolean => safeNamePattern.test(value);

const minimal = {
  image: `ghcr.io/anomalyco/opencode@sha256:${"4".repeat(64)}`,
  runsFolder: "/home/me/runs",
  credentialsFolder: "/home/me/ai-providers",
};

describe("validateConfig", () => {
  test("preview needs an explicit private IPv4 literal", () => {
    expect(validateConfig(minimal)).not.toHaveProperty("previewHost");
    for (const previewHost of ["192.168.50.20", "10.0.0.1", "172.31.255.254"])
      expect(validateConfig({ ...minimal, previewHost })).toMatchObject({
        previewHost,
      });
    for (const previewHost of [
      "0.0.0.0",
      "127.0.0.1",
      "::",
      "::ffff:10.42.0.216",
      "8.8.8.8",
      "172.32.0.1",
      "10.42.0.256",
      "10.42.0.216:3000",
      "runner-b",
    ]) {
      const refused = validateConfig({ ...minimal, previewHost });
      expect(refused).toMatchObject({ kind: "config-refused" });
      if (isConfigRefused(refused))
        expect(refused.problems.join()).toContain("previewHost");
    }
  });
  test("fills the page's defaults", () => {
    expect(validateConfig(minimal)).toEqual({
      ...minimal,
      timeoutCeilingSeconds: 3600,
      cpus: 2,
      memoryMiB: 4096,
      processLimit: 512,
      runsAtOnce: 2,
      stopGraceSeconds: 10,
      unreachableGraceSeconds: 60,
      leaseSeconds: 120,
      renewSeconds: 30,
      attemptLimit: 3,
      pollSeconds: 1,
    });
  });

  test("takes an optional name and refuses one that breaks the rule (spec 006, FR-002)", () => {
    expect(validateConfig({ ...minimal, name: "runner-a-2" })).toMatchObject({
      name: "runner-a-2",
    });
    for (const name of ["Runner-A", "run_er", "-a", "a-", "", "a".repeat(64)])
      expect(isConfigRefused(validateConfig({ ...minimal, name }))).toBe(true);
  });

  test("refuses an image not pinned by digest (spec 005, T064)", () => {
    for (const image of [
      "ghcr.io/anomalyco/opencode:2.4.5",
      "ghcr.io/anomalyco/opencode@sha256:abc",
      `opencode@sha256:${"A".repeat(64)}`,
    ])
      expect(isConfigRefused(validateConfig({ ...minimal, image }))).toBe(true);
  });

  test("code: absent by default; tokenFile and cacheFolder absolute, apiUrl defaulting to GitHub's (spec 015)", () => {
    expect("code" in (validateConfig(minimal) as object)).toBe(false);
    expect(
      validateConfig({
        ...minimal,
        code: { tokenFile: "/home/me/token", cacheFolder: "/home/me/cache" },
      }),
    ).toMatchObject({
      code: {
        tokenFile: "/home/me/token",
        cacheFolder: "/home/me/cache",
        apiUrl: "https://api.github.com",
      },
    });
    for (const code of [
      { tokenFile: "token", cacheFolder: "/c" },
      { tokenFile: "/t", cacheFolder: "/c", apiUrl: "ftp://x" },
      { tokenFile: "/t", cacheFolder: "/c", token: "inline" },
      { cacheFolder: "/c" },
    ])
      expect(isConfigRefused(validateConfig({ ...minimal, code }))).toBe(true);
  });

  test("accepts exactly one complete App or PAT credential", () => {
    const app = {
      appId: "123",
      installationId: "456",
      privateKeyFile: "/home/me/app.pem",
    };
    expect(
      isConfigRefused(
        validateConfig({ ...minimal, code: { cacheFolder: "/c", app } }),
      ),
    ).toBe(false);
    for (const code of [
      { cacheFolder: "/c", tokenFile: "/t", app },
      { cacheFolder: "/c", app: { ...app, appId: "1/x" } },
      { cacheFolder: "/c", app: { ...app, installationId: "" } },
      { cacheFolder: "/c", app: { ...app, privateKeyFile: "relative" } },
      { cacheFolder: "/c", app: { appId: "123" } },
    ])
      expect(isConfigRefused(validateConfig({ ...minimal, code }))).toBe(true);
  });

  test("twice renewSeconds must be below leaseSeconds", () => {
    expect(
      isConfigRefused(
        validateConfig({ ...minimal, leaseSeconds: 60, renewSeconds: 30 }),
      ),
    ).toBe(true);
    expect(
      isConfigRefused(
        validateConfig({ ...minimal, leaseSeconds: 61, renewSeconds: 30 }),
      ),
    ).toBe(false);
  });

  test("refuses an unknown key", () => {
    const result = validateConfig({ ...minimal, extra: 1 });
    expect(isConfigRefused(result)).toBe(true);
  });

  test("refuses a missing required field", () => {
    const { image: _image, ...rest } = minimal;
    expect(isConfigRefused(validateConfig(rest))).toBe(true);
  });

  test("refuses a relative path and a path with a comma", () => {
    expect(
      isConfigRefused(validateConfig({ ...minimal, runsFolder: "runs" })),
    ).toBe(true);
    expect(
      isConfigRefused(
        validateConfig({ ...minimal, credentialsFolder: "/a,readonly=false" }),
      ),
    ).toBe(true);
  });

  test("refuses a mistyped value", () => {
    expect(isConfigRefused(validateConfig({ ...minimal, cpus: "2" }))).toBe(
      true,
    );
    expect(isConfigRefused(validateConfig({ ...minimal, runsAtOnce: 0 }))).toBe(
      true,
    );
  });
});

describe("names", () => {
  test("safe names", () => {
    expect(isSafeName("run-7f3a")).toBe(true);
    expect(isSafeName("Run")).toBe(false);
    expect(isSafeName("-run")).toBe(false);
    expect(isSafeName("a".repeat(65))).toBe(false);
  });

  test("run and container names come from the run id and attempt", () => {
    expect(runName({ runId: "run-7f3a", attempt: 2 })).toBe("run-7f3a-2");
    expect(containerName({ runId: "run-7f3a", attempt: 2 })).toBe(
      "quatilo-run-run-7f3a-2",
    );
  });
});
