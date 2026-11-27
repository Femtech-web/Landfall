import { type Hex, bytesToHex, sha256 } from "viem";

/** A fresh 32-byte secret from the platform CSPRNG (Web Crypto in browsers and Node). */
export function generateSecret(): Hex {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
}

/** `sha256(abi.encodePacked(secret))`, the hashlock both chains check. */
export function hashSecret(secret: Hex): Hex {
  if (!/^0x[0-9a-fA-F]{64}$/.test(secret)) throw new Error("secret must be 32 bytes of hex");
  return sha256(secret);
}
