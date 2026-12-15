import type { TransactionalContentWrite } from "../ports.ts";

export const writeFakeContentInTransaction: TransactionalContentWrite<
  Map<string, Uint8Array>
> = async (contents, bytes) => {
  const hash = `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;
  if (!contents.has(hash)) contents.set(hash, new Uint8Array(bytes));
  return hash;
};
