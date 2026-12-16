import { expect, test } from "bun:test";
import {
  isDelivery,
  validateGeneratedLibraryFile,
  validateLibraryFile,
} from "../../src/domain/library-file.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

test("validates file names and actual content without trusting the declared type", () => {
  expect(validateLibraryFile("report.md", bytes("# Report"))).toEqual({
    kind: "valid",
    mediaType: "text/markdown",
  });
  expect(validateLibraryFile("report.json", bytes('{"ok":true}'))).toEqual({
    kind: "valid",
    mediaType: "application/json",
  });
  expect(validateLibraryFile("report.json", bytes("{"))).toEqual({
    kind: "invalid",
    reason: "invalid JSON",
  });
  expect(validateLibraryFile("../report.txt", bytes("x"))).toEqual({
    kind: "invalid",
    reason: "invalid name",
  });
  expect(validateLibraryFile("file.txt", new Uint8Array([0xff]))).toEqual({
    kind: "invalid",
    reason: "unsupported content",
  });
});

test("generated files require matching extensions and preserve human upload behavior", () => {
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(validateGeneratedLibraryFile("data.JSON", png).kind).toBe("invalid");
  expect(validateLibraryFile("data.JSON", png)).toEqual({
    kind: "valid",
    mediaType: "image/png",
  });
  expect(validateGeneratedLibraryFile("image.PNG", png)).toEqual({
    kind: "valid",
    mediaType: "image/png",
  });
  for (const name of ["bad.pdf", "bad.jpg", "bad.jpeg", "bad.png"])
    expect(validateGeneratedLibraryFile(name, bytes("plain")).kind).toBe(
      "invalid",
    );
  for (const name of ["bad.txt", "bad.md"])
    expect(validateGeneratedLibraryFile(name, png).kind).toBe("invalid");
  expect(validateGeneratedLibraryFile("bad.json", bytes("{")).kind).toBe(
    "invalid",
  );
  expect(
    validateGeneratedLibraryFile("bad.txt", new Uint8Array([255])).kind,
  ).toBe("invalid");
  expect(validateGeneratedLibraryFile("notes.other", bytes("plain"))).toEqual({
    kind: "valid",
    mediaType: "text/plain",
  });
  expect(validateGeneratedLibraryFile("image.other", png).kind).toBe(
    "excluded",
  );
  for (const name of ["FIELDS.JSON", "page.HTML", "page.htm", "drawing.SVG"])
    expect(validateGeneratedLibraryFile(name, bytes("text")).kind).toBe(
      "excluded",
    );
  expect(
    validateGeneratedLibraryFile("large.txt", new Uint8Array(10_000_001)).kind,
  ).toBe("invalid");
});

test("classifies unknown extensions by content before library limits", () => {
  const largeBinary = new Uint8Array(10_000_001);
  largeBinary.set([37, 80, 68, 70, 45]);
  for (const content of [
    largeBinary,
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    new Uint8Array([255, 216, 255]),
    bytes("%PDF-1.7"),
    new Uint8Array([255]),
  ]) {
    for (const name of ["file.other", "../invalid.other", "file"])
      expect(validateGeneratedLibraryFile(name, content)).toEqual({
        kind: "excluded",
      });
  }
  expect(
    validateGeneratedLibraryFile("file.other", new Uint8Array(10_000_001)),
  ).toEqual({ kind: "invalid", reason: "file too large" });
  expect(
    validateGeneratedLibraryFile("../invalid.other", bytes("text")),
  ).toEqual({
    kind: "invalid",
    reason: "invalid name",
  });
  for (const extension of ["constructor", "__proto__"])
    expect(
      validateGeneratedLibraryFile(`file.${extension}`, bytes("text")),
    ).toEqual({
      kind: "valid",
      mediaType: "text/plain",
    });
});

test("recognizes accepted binary signatures and limits actual bytes", () => {
  expect(
    validateLibraryFile(
      "image.txt",
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    ),
  ).toEqual({ kind: "valid", mediaType: "image/png" });
  expect(validateLibraryFile("large.txt", new Uint8Array(10_000_001))).toEqual({
    kind: "invalid",
    reason: "file too large",
  });
});

test("refuses reserved and unsupported file names", () => {
  for (const name of ["fields.json", "page.html", "drawing.svg"]) {
    expect(validateLibraryFile(name, bytes("text")).kind).toBe("invalid");
  }
});

test("accepts each supported content type and refuses invalid JSON and UTF-8", () => {
  const cases: readonly [string, Uint8Array, string][] = [
    ["plain.txt", bytes("plain"), "text/plain"],
    ["notes.md", bytes("# notes"), "text/markdown"],
    ["data.json", bytes('{"ok":true}'), "application/json"],
    ["report.pdf", bytes("%PDF-1.7"), "application/pdf"],
    [
      "image.png",
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      "image/png",
    ],
    ["image.jpg", new Uint8Array([255, 216, 255, 0]), "image/jpeg"],
  ];
  for (const [name, contents, mediaType] of cases)
    expect(validateLibraryFile(name, contents)).toEqual({
      kind: "valid",
      mediaType,
    });
  expect(validateLibraryFile("bad.json", bytes("{")).kind).toBe("invalid");
  expect(validateLibraryFile("bad.txt", new Uint8Array([0xff])).kind).toBe(
    "invalid",
  );
  expect(
    validateLibraryFile("limit.txt", new Uint8Array(10_000_000)).kind,
  ).toBe("valid");
});

test("only output under files/ is a delivery for people", () => {
  for (const path of ["files/analysis.md", "files/nested/chart.png"])
    expect(isDelivery(path)).toBe(true);
  for (const path of [
    "spec.md",
    "rollout.json",
    "fields.json",
    "files",
    "files/",
    "notes/files/a.md",
    "Files/a.md",
  ])
    expect(isDelivery(path)).toBe(false);
});
