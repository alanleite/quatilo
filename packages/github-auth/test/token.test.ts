import { expect, test } from "bun:test";
import { trustedApi, trustedRepository } from "../src/domain/token.ts";

test("only GitHub's API or an explicit loopback stand-in is trusted", () => {
  for (const url of [
    "https://api.github.com",
    "http://127.0.0.1:8123",
    "http://localhost:8123",
  ])
    expect(trustedApi(url)).toBe(true);
  for (const url of [
    "http://api.github.com",
    "https://api.github.com.evil.example",
    "https://api.github.com@evil.example",
    "https://api.github.com:444",
    "https://api.github.com/path",
    "https://api.github.com/?x=secret",
    "http://10.42.0.1",
  ])
    expect(trustedApi(url)).toBe(false);
});

test("App tokens only go to the exact HTTPS GitHub origin", () => {
  expect(trustedRepository("https://github.com/acme/repo.git")).toBe(true);
  for (const url of [
    "https://github.com.evil.example/acme/repo.git",
    "https://github.com@evil.example/acme/repo.git",
    "https://github.com:444/acme/repo.git",
    "http://github.com/acme/repo.git",
    "git@github.com:acme/repo.git",
  ])
    expect(trustedRepository(url)).toBe(false);
});
