import { createCipheriv, createHash, randomBytes } from "node:crypto";

const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

export function sealTestSession(
  session: {
    token: string;
    role: string;
    email?: string;
    displayName?: string;
  },
  base64Key: string,
  nowMs: number = Date.now(),
): string {
  const activeKey = Buffer.from(base64Key, "base64");
  if (activeKey.length !== 32) {
    throw new Error("Expected 32-byte base64 BFF session key");
  }
  const kid = createHash("sha256").update(activeKey).digest("hex").slice(0, 8);
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + SESSION_MAX_AGE_SECONDS;
  const plaintext = JSON.stringify({
    token: session.token,
    role: session.role,
    ...(session.email ? { email: session.email } : {}),
    ...(session.displayName ? { displayName: session.displayName } : {}),
    iat,
    exp,
  });
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", activeKey, nonce);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    "v1",
    kid,
    nonce.toString("base64url"),
    encrypted.toString("base64url"),
    tag.toString("base64url"),
  ].join(".");
}
