import { z } from "zod";

export type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | JsonObject;

export type JsonObject = { readonly [key: string]: Json };

export function isObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

export const storageString = (value: string): boolean =>
  !value.includes("\0") && value.isWellFormed();

function checkJson(
  value: unknown,
  depth: number,
  forStorage: boolean,
): boolean {
  if (depth < 0) return false;
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "string") return !forStorage || storageString(value);
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value))
    return value.every((item) => checkJson(item, depth - 1, forStorage));
  return (
    isObject(value) &&
    Object.entries(value).every(
      ([key, item]) =>
        (!forStorage || storageString(key)) &&
        checkJson(item, depth - 1, forStorage),
    )
  );
}

export const json = z.custom<Json>((value) => checkJson(value, 2048, false));

export const storableJson = (value: unknown, depth: number): boolean =>
  checkJson(value, depth, true);

export function fitsJsonBytes(value: unknown, bytes: number): boolean {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength <= bytes;
  } catch {
    return false;
  }
}
