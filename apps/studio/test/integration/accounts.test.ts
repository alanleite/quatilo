// Studio's `user-password` as a process on PostgreSQL, against the API of a
// running Studio (specs/010-user-password, User Story 1).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { recreate } from "./setup.ts";
import {
  fixtureWorkspace,
  removeFolder,
  startStudio,
} from "./studio-process.ts";

const workspace = fixtureWorkspace();
let studio: Awaited<ReturnType<typeof startStudio>>;

beforeAll(async () => {
  await recreate();
  studio = await startStudio(workspace);
});

afterAll(async () => {
  await studio?.stop();
  removeFolder(workspace);
});

const signInStatus = async (username: string, password: string) =>
  (await studio.call("POST", "/sessions", null, { username, password })).status;

describe("studio user-password", () => {
  test("a too-short password exits 2 and changes nothing", async () => {
    await studio.signIn("ana");
    const refused = await studio.changePassword("ana", "short");
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain("the password needs 8 to 1024 characters");
    expect((await studio.call("GET", "/flows", "ana")).status).toBe(200);
    expect(await signInStatus("ana", "a-long-password")).toBe(201);
  });

  test("only the new password signs in, and the old token stops working", async () => {
    const before = studio.tokens.get("ana");
    expect((await studio.call("GET", "/flows", "ana")).status).toBe(200);
    const changed = await studio.changePassword("ana", "a-new-password");
    expect(changed.code).toBe(0);
    expect(changed.stderr).toContain("changed the password of ana");
    expect(studio.tokens.get("ana")).toBe(before);
    const old = await studio.call("GET", "/flows", "ana");
    expect(old.status).toBe(401);
    expect(old.body.error?.code).toBe("unauthenticated");
    expect(await signInStatus("ana", "a-long-password")).toBe(401);
    expect(await signInStatus("ana", "a-new-password")).toBe(201);
  });

  test("an unknown account exits 2 with a message and creates nothing", async () => {
    const refused = await studio.changePassword("caio", "a-new-password");
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain("caio has no account");
    expect(await signInStatus("caio", "a-new-password")).toBe(401);
  });

  test("user-add follows the same password rule", async () => {
    const refused = await studio.addUser("caio", "short");
    expect(refused.code).toBe(2);
    expect(refused.stderr).toContain("the password needs 8 to 1024 characters");
  });
});
