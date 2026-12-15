import { expect, test } from "bun:test";
import { isArgumentsRefused, parseCommand } from "../../src/domain/command.ts";

test("serve takes Studio's URL, and defaults the host and port", () => {
  expect(parseCommand(["serve", "--studio", "http://127.0.0.1:4310/"])).toEqual(
    {
      command: "serve",
      studio: "http://127.0.0.1:4310",
      host: "127.0.0.1",
      port: 4320,
    },
  );
  expect(
    parseCommand([
      "serve",
      "--studio",
      "https://s.example",
      "--host",
      "0.0.0.0",
      "--port",
      "4380",
    ]),
  ).toEqual({
    command: "serve",
    studio: "https://s.example",
    host: "0.0.0.0",
    port: 4380,
  });
});

test("bad arguments are refused with every problem and the usage", () => {
  const refused = parseCommand([
    "serve",
    "--studio",
    "ftp://x",
    "--port",
    "99999",
    "--x",
    "1",
    "extra",
  ]);
  expect(isArgumentsRefused(refused)).toBe(true);
  if (!isArgumentsRefused(refused)) return;
  expect(refused.problems).toEqual([
    "unknown option --x",
    "unexpected argument extra",
    "--studio must be an http:// or https:// URL",
    "--port must be a port number",
    expect.stringContaining("usage:"),
  ]);
  expect(isArgumentsRefused(parseCommand([]))).toBe(true);
  for (const port of ["1e3", "0x10", " 80", "-1", "4380.5"])
    expect(
      isArgumentsRefused(
        parseCommand(["serve", "--studio", "http://a", "--port", port]),
      ),
    ).toBe(true);
  expect(isArgumentsRefused(parseCommand(["serve"]))).toBe(true);
  expect(isArgumentsRefused(parseCommand(["serve", "--studio"]))).toBe(true);
  expect(
    isArgumentsRefused(
      parseCommand(["serve", "--studio", "http://a", "--studio", "http://b"]),
    ),
  ).toBe(true);
});
