import Redis from "ioredis";

/**
 * Lazy-initialized Redis client for multi-instance shared state (pending transactions, sessions).
 * Reads REDIS_URL / REDIS_TLS_URL on first access (after dotenv.config() has run) and
 * falls back to in-memory storage if not configured.
 */

let redisClient: Redis | null = null;
let redisAvailable = false;
let initialized = false;

function ensureInitialized(): void {
  if (initialized) return;
  initialized = true;

  const redisUrl = (process.env.REDIS_URL || process.env.REDIS_TLS_URL || "").trim();
  if (!redisUrl) {
    console.warn("[Redis] REDIS_URL not configured — using in-memory fallback (single-instance only).");
    return;
  }

  try {
    redisClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      retryStrategy: (times) => {
        const delay = Math.min(times * 500, 30_000);
        console.warn(`[Redis] Reconnecting (attempt ${times}) in ${delay}ms`);
        redisAvailable = false;
        return delay;
      },
      reconnectOnError: (err) => {
        console.warn("[Redis] Connection error, attempting reconnect:", err.message);
        return true;
      },
    });

    redisClient.on("connect", () => {
      redisAvailable = true;
      console.log("[Redis] Connected successfully.");
    });

    redisClient.on("ready", () => {
      redisAvailable = true;
    });

    redisClient.on("error", (err) => {
      console.error("[Redis] Error:", err.message);
      redisAvailable = false;
    });

    redisClient.on("close", () => {
      redisAvailable = false;
    });
  } catch (err) {
    console.error("[Redis] Failed to initialize:", err);
    redisClient = null;
    redisAvailable = false;
  }
}

export function getRedis(): Redis | null {
  ensureInitialized();
  return redisClient;
}

export function isRedisAvailable(): boolean {
  ensureInitialized();
  return redisAvailable && redisClient !== null;
}
