import { constants, createPrivateKey, privateDecrypt, type KeyObject } from "node:crypto";

// The payout worker's side of a box's sealed payload (Node only). The browser seals with privatepay.ts `seal`.

/** BOX_PRIVATE_KEY as DEPLOY.md makes it: PKCS#8 DER, base64. */
export const boxKeyFrom = (b64: string) => createPrivateKey({ key: Buffer.from(b64, "base64"), format: "der", type: "pkcs8" });

export const openPayload = (key: KeyObject, payload: string) =>
  JSON.parse(privateDecrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(payload, "base64")).toString()) as { w: string; s: string; p: number };
