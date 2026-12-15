import type { AlertDigest } from "../ports.ts";

export const fakeAlertDigest: AlertDigest = {
  digest(message) {
    return new Bun.CryptoHasher("sha256")
      .update(JSON.stringify(message), "utf8")
      .digest("hex");
  },
};
