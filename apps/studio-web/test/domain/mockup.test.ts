import { expect, test } from "bun:test";
import {
  mockupFile,
  mockupPoint,
  previewPoint,
} from "../../src/domain/mockup.ts";

test("mockups use exact HTML file paths from the selected version", () => {
  const file = { path: "nested/index.html", size: 20 };
  expect(mockupFile(file.path, [file])).toEqual(file);
  expect(
    mockupFile(file.path, [{ path: "index.html", size: 20 }]),
  ).toBeUndefined();
  expect(
    mockupFile("note.txt", [{ path: "note.txt", size: 20 }]),
  ).toBeUndefined();
  expect(mockupFile({ path: file.path }, [file])).toBeUndefined();
});

test("only well-formed points on the displayed file become pins", () => {
  const file = "screen.html";
  const data = { x: 0, y: 1 };
  expect(mockupPoint({ file, data }, file)).toEqual(data);
  for (const anchor of [
    undefined,
    { data },
    { file: "other.html", data },
    { file, data: { x: "0", y: 1 } },
    { file, data: { x: -0.1, y: 1 } },
    { file, data: { x: 0, y: Infinity } },
  ]) {
    expect(mockupPoint(anchor, file)).toBeNull();
  }
  expect(previewPoint(1.001, -0.001)).toEqual({ x: 1, y: 0 });
  expect(previewPoint(Number.NaN, 0.5)).toEqual({ x: 0, y: 0.5 });
});
