export type FileValidation =
  | Readonly<{ kind: "valid"; mediaType: string }>
  | Readonly<{ kind: "invalid"; reason: string }>;

const prefix = (bytes: Uint8Array, signature: readonly number[]): boolean =>
  signature.every((value, index) => bytes[index] === value);

export function validateLibraryFile(
  name: string,
  bytes: Uint8Array,
): FileValidation {
  if (
    name === "" ||
    name === "." ||
    name === ".." ||
    [...name].some((character) => {
      const code = character.codePointAt(0) ?? 0;
      return (
        character === "/" || character === "\\" || code < 32 || code === 127
      );
    }) ||
    new TextEncoder().encode(name).byteLength > 255
  )
    return { kind: "invalid", reason: "invalid name" };
  if (bytes.byteLength > 10_000_000)
    return { kind: "invalid", reason: "file too large" };
  const lowerName = name.toLowerCase();
  if (lowerName === "fields.json" || /\.(html?|svg)$/.test(lowerName))
    return { kind: "invalid", reason: "unsupported content" };
  if (prefix(bytes, [137, 80, 78, 71, 13, 10, 26, 10]))
    return { kind: "valid", mediaType: "image/png" };
  if (prefix(bytes, [255, 216, 255]))
    return { kind: "valid", mediaType: "image/jpeg" };
  if (prefix(bytes, [37, 80, 68, 70, 45]))
    return { kind: "valid", mediaType: "application/pdf" };
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { kind: "invalid", reason: "unsupported content" };
  }
  if (name.toLowerCase().endsWith(".json")) {
    try {
      JSON.parse(text);
    } catch {
      return { kind: "invalid", reason: "invalid JSON" };
    }
    return { kind: "valid", mediaType: "application/json" };
  }
  return {
    kind: "valid",
    mediaType: name.toLowerCase().endsWith(".md")
      ? "text/markdown"
      : "text/plain",
  };
}

export const deliveryFolder = "files/";

export const isDelivery = (path: string): boolean =>
  path.startsWith(deliveryFolder) && path.length > deliveryFolder.length;

export function validateGeneratedLibraryFile(
  name: string,
  bytes: Uint8Array,
): FileValidation | Readonly<{ kind: "excluded" }> {
  const lowerName = name.toLowerCase();
  if (lowerName === "fields.json" || /\.(html?|svg)$/.test(lowerName))
    return { kind: "excluded" };

  const extension = lowerName.match(/\.([^.]+)$/)?.[1];
  const expected: Record<string, string> = {
    txt: "text/plain",
    md: "text/markdown",
    json: "application/json",
    pdf: "application/pdf",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
  };
  const mediaType =
    extension !== undefined && Object.hasOwn(expected, extension)
      ? expected[extension]
      : undefined;
  if (mediaType !== undefined) {
    const validation = validateLibraryFile(name, bytes);
    if (validation.kind === "invalid") return validation;
    return validation.mediaType === mediaType
      ? validation
      : { kind: "invalid", reason: "content does not match extension" };
  }
  if (
    prefix(bytes, [137, 80, 78, 71, 13, 10, 26, 10]) ||
    prefix(bytes, [255, 216, 255]) ||
    prefix(bytes, [37, 80, 68, 70, 45])
  )
    return { kind: "excluded" };
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { kind: "excluded" };
  }
  return validateLibraryFile(name, bytes);
}
