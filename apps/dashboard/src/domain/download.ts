// Files a person downloads from the dashboard: one content, or several in a
// zip. Text is masked like everything the page shows; a binary content leaves
// as stored, since nothing in it reads as a secret-like text.
import { maskText } from "./mask.ts";

export type Download = Readonly<{
  filename: string;
  contentType: string;
  /** The body, in parts to send one after the other. */
  parts: readonly Uint8Array[];
}>;

/** A file name safe in a Content-Disposition header and on any disk. */
export function safeName(name: string | null, fallback: string): string {
  const last = (name ?? "").split(/[\\/]/).at(-1) ?? "";
  const clean = last
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 120);
  return clean === "" ? fallback : clean;
}

/** A zip entry path without parent steps, absolute roots or odd characters. */
export function safePath(path: string, fallback: string): string {
  const parts = path
    .split(/[\\/]+/)
    .filter((part) => part !== "" && part !== "." && part !== "..")
    .map((part) => part.replace(/[^A-Za-z0-9._ -]+/g, "_"));
  return parts.length === 0 ? fallback : parts.join("/").slice(0, 240);
}

/** The bytes a person gets: masked text when they decode as UTF-8, else as stored. */
export function maskedBytes(bytes: Uint8Array): Readonly<{
  text: boolean;
  bytes: Uint8Array;
}> {
  if (bytes.includes(0)) return { text: false, bytes };
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { text: true, bytes: new TextEncoder().encode(maskText(text)) };
  } catch {
    return { text: false, bytes };
  }
}

const crcTable: readonly number[] = Array.from({ length: 256 }, (_, n) =>
  Array.from({ length: 8 }).reduce<number>(
    (c) => (c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1),
    n,
  ),
);

/** CRC-32 as zip uses it. */
export function crc32(bytes: Uint8Array): number {
  const crc = bytes.reduce(
    (c, byte) => (crcTable[(c ^ byte) & 0xff] as number) ^ (c >>> 8),
    0xffffffff,
  );
  return (crc ^ 0xffffffff) >>> 0;
}

const u16 = (value: number) => [value & 0xff, (value >>> 8) & 0xff];
const u32 = (value: number) => [
  value & 0xff,
  (value >>> 8) & 0xff,
  (value >>> 16) & 0xff,
  (value >>> 24) & 0xff,
];

/**
 * A zip with every file stored, not compressed, as the parts to send in order:
 * readable by any unzip and built without a library. Names repeat as given;
 * the caller makes them unique.
 */
export function zipOf(
  files: readonly Readonly<{ name: string; bytes: Uint8Array }>[],
): readonly Uint8Array[] {
  const encoder = new TextEncoder();
  const entries = files.map((file) => ({
    name: encoder.encode(file.name),
    bytes: file.bytes,
    crc: crc32(file.bytes),
  }));
  const sizeOf = (entry: (typeof entries)[number]) =>
    30 + entry.name.length + entry.bytes.length;
  const offsets = Array.from({ length: entries.length + 1 }, (_, index) =>
    entries.slice(0, index).reduce((sum, entry) => sum + sizeOf(entry), 0),
  );
  const header = (entry: (typeof entries)[number]) => [
    ...u16(20),
    ...u16(0x0800),
    ...u16(0),
    ...u16(0),
    ...u16(0x21),
    ...u32(entry.crc),
    ...u32(entry.bytes.length),
    ...u32(entry.bytes.length),
    ...u16(entry.name.length),
    ...u16(0),
  ];
  const local = entries.flatMap((entry) => [
    new Uint8Array([...u32(0x04034b50), ...header(entry), ...entry.name]),
    entry.bytes,
  ]);
  const central = new Uint8Array(
    entries.flatMap((entry, index) => [
      ...u32(0x02014b50),
      ...u16(20),
      ...header(entry),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(offsets[index] as number),
      ...entry.name,
    ]),
  );
  const end = new Uint8Array([
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(entries.length),
    ...u16(entries.length),
    ...u32(central.length),
    ...u32(offsets.at(-1) as number),
    ...u16(0),
  ]);
  return [...local, central, end];
}

/**
 * Names made unique in order: the second "a.md" becomes "a-2.md", the third
 * "a-3.md".
 */
export function uniqueNames(names: readonly string[]): readonly string[] {
  return names.map((name, index) => {
    const seen = names.slice(0, index).filter((other) => other === name).length;
    if (seen === 0) return name;
    const dot = name.lastIndexOf(".");
    const split = dot > 0 && dot > name.lastIndexOf("/");
    return split
      ? `${name.slice(0, dot)}-${seen + 1}${name.slice(dot)}`
      : `${name}-${seen + 1}`;
  });
}
