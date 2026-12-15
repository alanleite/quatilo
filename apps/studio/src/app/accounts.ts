// Accounts and sign-in: Authentication proves who a person is, Studio gives
// a token (docs/architecture/studio.md, "Extension").
import { isProblems } from "../domain/catalog.ts";
import { type Refusal, refusal } from "../domain/errors.ts";
import { passwordProblem } from "../domain/password.ts";
import type { StudioPorts } from "./context.ts";

/** Seven days (specs/007-studio/spec.md, Assumptions). */
export const sessionMs = 7 * 24 * 60 * 60 * 1000;

export async function signIn<Tx>(
  ports: StudioPorts<Tx>,
  username: string,
  password: string,
): Promise<
  Readonly<{ token: string; username: string; expiresAt: string }> | Refusal
> {
  if (!(await ports.auth.verify(username, password)))
    return refusal("unauthenticated", "wrong username or password");
  const token = ports.ids.token();
  const expiresAt = new Date(
    Date.parse(ports.clock.now()) + sessionMs,
  ).toISOString();
  await ports.store.createSession(token, username, expiresAt);
  return { token, username, expiresAt };
}

/** The person a token signs in, or a refusal. */
export async function personOf<Tx>(
  ports: StudioPorts<Tx>,
  token: string | null,
): Promise<string | Refusal> {
  const person =
    token === null
      ? null
      : await ports.store.personOfToken(token, ports.clock.now());
  return person ?? refusal("unauthenticated", "sign in first");
}

/** Why a new account for this username and password is refused, or null. */
async function newAccountRefusal<Tx>(
  ports: StudioPorts<Tx>,
  username: string,
  password: string,
): Promise<Refusal | null> {
  const problem = passwordProblem(password);
  if (problem !== null) return refusal("invalid-password", problem);
  const roles = await ports.roles.rolesOf(username);
  if (isProblems(roles))
    return refusal(
      "workspace-invalid",
      "the workspace's teams cannot be read",
      roles.problems,
    );
  return roles === null
    ? refusal("not-a-member", `${username} is not in the workspace's teams/`)
    : null;
}

/** Creates a local account for a member of the workspace's teams. */
export async function addAccount<Tx>(
  ports: StudioPorts<Tx>,
  username: string,
  password: string,
): Promise<"created" | Refusal> {
  const refused = await newAccountRefusal(ports, username, password);
  if (refused !== null) return refused;
  const created = await ports.auth.addAccount(
    username,
    password,
    ports.clock.now(),
  );
  return created === "created"
    ? created
    : refusal("account-exists", `${username} already has an account`);
}

/**
 * Creates the first account, for a member of the workspace's teams, only when
 * Studio has no account at all; "accounts-exist" changes nothing.
 */
export async function addFirstAccount<Tx>(
  ports: StudioPorts<Tx>,
  username: string,
  password: string,
): Promise<"created" | "accounts-exist" | Refusal> {
  const refused = await newAccountRefusal(ports, username, password);
  if (refused !== null) return refused;
  return ports.auth.addFirstAccount(username, password, ports.clock.now());
}

/**
 * Replaces an account's password and ends its tokens, after the new hash is
 * stored so no sign-in with the old password keeps a token
 * (specs/010-user-password/spec.md).
 */
export async function changePassword<Tx>(
  ports: StudioPorts<Tx>,
  username: string,
  password: string,
): Promise<"changed" | Refusal> {
  const problem = passwordProblem(password);
  if (problem !== null) return refusal("invalid-password", problem);
  if ((await ports.auth.setPassword(username, password)) === "unknown")
    return refusal("unknown-account", `${username} has no account`);
  await ports.store.endSessions(username, ports.clock.now());
  return "changed";
}
