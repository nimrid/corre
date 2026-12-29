import { Resend } from "resend";
import dotenv from "dotenv";

dotenv.config();

let cachedClient: Resend | null = null;
let cachedApiKey: string | null = null;

/**
 * Lazily initializes and returns the Resend client, or `null` when
 * `RESEND_API_KEY` is missing/empty so the server never crashes at boot.
 */
export function getResendClient(): Resend | null {
  const apiKey = (process.env.RESEND_API_KEY || "").trim();
  if (!apiKey) return null;

  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new Resend(apiKey);
    cachedApiKey = apiKey;
  }
  return cachedClient;
}
