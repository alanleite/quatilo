export function fingerprint(
  files: readonly { file: string; text: string }[],
): string {
  const hash = new Bun.CryptoHasher("sha256");
  for (const { file, text } of files) hash.update(`${file}\0${text}\0`);
  return `sha256:${hash.digest("hex")}`;
}
