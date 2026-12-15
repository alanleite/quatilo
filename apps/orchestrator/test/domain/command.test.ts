import { expect, test } from "bun:test";
import { isArgumentsRefused, parseCommand } from "../../src/domain/command.ts";

test("serve takes the workspace folder; anything else is refused", () => {
  expect(parseCommand(["serve", "--workspace", "ws"])).toEqual({
    command: "serve",
    workspace: "ws",
  });
  for (const argv of [
    [],
    ["run"],
    ["serve"],
    ["serve", "--workspace"],
    ["serve", "--workspace", "ws", "--port", "1"],
  ]) {
    const parsed = parseCommand(argv);
    expect(isArgumentsRefused(parsed)).toBe(true);
  }
});
