import { expect, test } from "bun:test";
import { githubAuthentication } from "../../src/domain/github-auth.ts";

test("selects exactly one complete code host authentication mode", () => {
  expect(githubAuthentication({})).toEqual({ kind: "none" });
  expect(githubAuthentication({ QUATILO_GITHUB_TOKEN: "pat" })).toEqual({
    kind: "token",
    token: "pat",
  });
  const env = {
    QUATILO_GITHUB_APP_ID: "123",
    QUATILO_GITHUB_INSTALLATION_ID: "456",
    QUATILO_GITHUB_PRIVATE_KEY_FILE: "/private/app.pem",
  };
  expect(githubAuthentication(env)).toEqual({
    kind: "app",
    app: {
      appId: "123",
      installationId: "456",
      privateKeyFile: "/private/app.pem",
    },
  });
  expect(githubAuthentication({ ...env, QUATILO_GITHUB_TOKEN: "pat" })).toEqual(
    { kind: "invalid" },
  );
  expect(githubAuthentication({ ...env, QUATILO_GITHUB_TOKEN: "" })).toEqual({
    kind: "invalid",
  });
  expect(
    githubAuthentication({ ...env, QUATILO_GITHUB_INSTALLATION_ID: "" }),
  ).toEqual({ kind: "invalid" });
  expect(
    githubAuthentication({
      ...env,
      QUATILO_GITHUB_PRIVATE_KEY_FILE: "relative",
    }),
  ).toEqual({ kind: "invalid" });
});
