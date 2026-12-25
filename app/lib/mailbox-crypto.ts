import "server-only";
import crypto from "crypto";

// Symmetric encryption for stored IMAP passwords. Format is shared with the PHP
// poller (api/poll_inbox.php): "g1.<ivB64>.<tagB64>.<ciphertextB64>", AES-256-GCM,
// key = SHA-256(MAILBOX_ENC_KEY) raw bytes. The key never leaves the server; the
// client never sees the plaintext password.

function key(): Buffer {
  const secret = process.env.MAILBOX_ENC_KEY;
  if (!secret) {
    throw new Error("MAILBOX_ENC_KEY is not set");
  }
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `g1.${iv.toString("base64")}.${tag.toString("base64")}.${ct.toString("base64")}`;
}

export function decryptSecret(enc: string): string {
  const parts = (enc || "").split(".");
  if (parts.length !== 4 || parts[0] !== "g1") {
    throw new Error("Unrecognized ciphertext format");
  }
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const ct = Buffer.from(parts[3], "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}
