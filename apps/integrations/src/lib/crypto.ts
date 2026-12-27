import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { secretFor } from "@openten8/service-config";
import type { EncryptedSecret } from "@openten8/types";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;

/** This service is the only place game-server keys are encrypted and decrypted. */
const key = secretFor("game-server-keys");

export function encryptSecret(plaintext: string): EncryptedSecret {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64")
  };
}

export function decryptSecret(secret: EncryptedSecret): string {
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(secret.iv, "base64"));
  decipher.setAuthTag(Buffer.from(secret.authTag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(secret.ciphertext, "base64")),
    decipher.final()
  ]);
  return plaintext.toString("utf8");
}

/** A non-secret masked hint for the UI: an ellipsis plus the last 4 characters. */
export function maskHint(plaintext: string): string {
  return `…${plaintext.slice(-4)}`;
}
