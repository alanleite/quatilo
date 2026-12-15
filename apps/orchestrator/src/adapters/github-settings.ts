import {
  createTokenProvider,
  signAppJwt,
  type TokenProvider,
  trustedApi,
} from "@quatilo/github-auth";
import { githubAuthentication } from "../domain/github-auth.ts";
import { appKeyIsPrivate } from "./github-app-key.ts";

export function createGitHubSettings(
  input: Readonly<{
    workspace: string;
    repository: string;
    read: () => Promise<
      Readonly<{
        apiUrl: string;
        env: Readonly<Record<string, string>>;
        problem?: string | null;
      }>
    >;
  }>,
) {
  let identity: string | null = null;
  let provider: TokenProvider | null = null;
  const settings = async () => {
    const current = await input.read().catch(() => null);
    if (current === null)
      return {
        apiUrl: "https://api.github.com",
        token: null,
        problem: "the code host configuration cannot be read",
      };
    const failure = (problem: string) => ({
      apiUrl: current.apiUrl,
      token: null,
      problem,
    });
    if (current.problem) return failure(current.problem);
    const auth = githubAuthentication(current.env);
    if (auth.kind === "invalid")
      return failure("the code host credentials are incomplete or ambiguous");
    if (auth.kind === "none")
      return { apiUrl: current.apiUrl, token: null, problem: null };
    if (auth.kind === "token")
      return { apiUrl: current.apiUrl, token: auth.token, problem: null };
    if (!trustedApi(current.apiUrl))
      return failure("the GitHub App API address is not trusted");
    const next = JSON.stringify([
      current.apiUrl,
      auth.app.appId,
      auth.app.installationId,
      auth.app.privateKeyFile,
    ]);
    if (provider === null || next !== identity) {
      const app = auth.app;
      provider = createTokenProvider({
        appId: app.appId,
        installationId: app.installationId,
        apiUrl: current.apiUrl,
        now: Date.now,
        sign: async () => {
          if (
            !(await appKeyIsPrivate(
              app.privateKeyFile,
              input.workspace,
              input.repository,
            ))
          )
            return null;
          return signAppJwt(app.appId, app.privateKeyFile, Date.now());
        },
      });
      identity = next;
    }
    const token = await provider.get();
    if ("failed" in token) return failure(token.failed);
    return { apiUrl: current.apiUrl, token: token.token, problem: null };
  };
  return Object.assign(settings, {
    invalidate: () => provider?.invalidate(),
  });
}
