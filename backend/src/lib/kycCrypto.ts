import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;

function getEncryptionKey(): Buffer {
  const configured = (process.env.KYC_ENCRYPTION_KEY || "").trim();
  if (configured) {
    // Support 64-char hex (32 bytes) directly, or derive 32-byte key via SHA-256
    if (/^[0-9a-fA-F]{64}$/.test(configured)) {
      return Buffer.from(configured, "hex");
    }
    return crypto.createHash("sha256").update(configured, "utf8").digest();
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "KYC_ENCRYPTION_KEY is required in production to encrypt government ID records.",
    );
  }

  // Non-production fallback derived from PRIVY_APP_SECRET or a fixed dev seed
  const devSeed = (process.env.PRIVY_APP_SECRET || "corre-dev-kyc-fallback-key").trim();
  console.warn(
    "[KYC Crypto] KYC_ENCRYPTION_KEY is not set — using dev fallback key (set KYC_ENCRYPTION_KEY in production).",
  );
  return crypto.createHash("sha256").update(devSeed, "utf8").digest();
}

/**
 * Encrypts a government ID (BVN/NIN) with AES-256-GCM and a fresh 96-bit random IV.
 * Output format: `v1:<iv_b64>:<authTag_b64>:<ciphertext_b64>`
 */
export function encryptKycId(plainId: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plainId, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts a stored `v1:...` AES-256-GCM government ID (for internal compliance use only).
 */
export function decryptKycId(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Unsupported KYC ciphertext format");
  }
  const key = getEncryptionKey();
  const iv = Buffer.from(parts[1], "base64");
  const authTag = Buffer.from(parts[2], "base64");
  const ciphertext = Buffer.from(parts[3], "base64");

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

/**
 * Keyed HMAC-SHA256 hash for uniqueness enforcement without querying plaintext IDs.
 */
export function hashKycId(country: string, idType: string, plainId: string): string {
  const key = getEncryptionKey();
  return crypto
    .createHmac("sha256", key)
    .update(`${country.toUpperCase()}:${idType.toUpperCase()}:${plainId.trim()}`)
    .digest("hex");
}

