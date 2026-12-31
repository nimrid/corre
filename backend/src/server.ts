import express from "express";
import cors from "cors";
import compression from "compression";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";

// Route modules
import userRoutes from "./routes/userRoutes.js";
import transactionRoutes from "./routes/transactionRoutes.js";
import savingsRoutes from "./routes/savingsRoutes.js";
import stockRoutes from "./routes/stockRoutes.js";
import sunriseRoutes from "./routes/sunriseRoutes.js";
import withdrawalRoutes from "./routes/withdrawalRoutes.js";
import gasSponsorshipRoutes from "./routes/gasSponsorshipRoutes.js";
import pajSessionRoutes from "./routes/pajSessionRoutes.js";
import luloRoutes from "./routes/luloRoutes.js";
import marketProxyRoutes from "./routes/marketProxyRoutes.js";
import pajRampRoutes from "./routes/pajRampRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import privateMarketRoutes from "./routes/privateMarketRoutes.js";
import heliusWebhookRoutes from "./routes/heliusWebhook.js";
import privyWebhookRoutes from "./routes/privyWebhook.js";
import pajWebhookRoutes from "./routes/pajWebhook.js";
import adminRoutes from "./routes/adminRoutes.js";
import rpcRoutes from "./routes/rpcRoutes.js";
import oauthRoutes, { handleOAuthRegister } from "./routes/oauthRoutes.js";

// ── Schema bootstrap & DB pool
import { runMigrations } from "./migrations.js";
import { pool } from "./db.js";

// ── Environment ──────────────────────────────────────────────────────────────
dotenv.config();

const app = express();
app.set("trust proxy", 1);
const port = process.env.PORT || 4000;

// ── CORS ─────────────────────────────────────────────────────────────────────
const ALLOWED_ORIGINS = [
  // Local development
  "http://localhost:3000",
  "http://localhost:4000",
  "http://localhost:5173",
  "http://localhost:5178",
  "http://localhost:8080",
  // AI Platforms (ChatGPT & Claude)
  "https://chatgpt.com",
  "https://chat.openai.com",
  "https://platform.openai.com",
  "https://claude.ai",
  // Production
  "https://defi-corre.onrender.com",
  "https://corre.bond",
  "https://www.corre.bond",
  "https://app.corre.bond",
  "https://api.corre.bond",
  "https://mcp.corre.bond",
  "https://admincorre.netlify.app",
];

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    if (!origin || ALLOWED_ORIGINS.includes(origin) || origin.endsWith(".openai.com") || origin.endsWith(".chatgpt.com")) {
      callback(null, true);
    } else {
      console.warn(`[CORS] Blocked request from origin: ${origin}`);
      callback(new Error(`CORS: origin ${origin} not allowed`));
    }
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "x-privy-token",
    "x-user-token",
    // PAJ Ramp session token for proxied /paj-ramp/* routes
    "x-paj-token",
    // Solana web3.js RPC client header (sent by Connection on /rpc/solana)
    "solana-client",
    // Admin dashboard authentication
    "x-admin-key",
    // Svix webhook verification headers
    "svix-id",
    "svix-timestamp",
    "svix-signature",
    // ngrok browser warning bypass
    "ngrok-skip-browser-warning",
  ],
  // Expose the auth challenge header so MCP clients (ChatGPT/Claude) can read
  // it and trigger their native re-auth flow.
  exposedHeaders: ["WWW-Authenticate", "Mcp-Session-Id"],
};

app.use(cors(corsOptions));

// Handle all pre-flight requests
app.options("*", cors(corsOptions));

// ── Compression (must be first — compresses all subsequent responses) ─────────
// Automatically gzip/deflates responses >1KB, saving 60-80% bandwidth on JSON.
// Bypass SSE / MCP streaming responses so events flush immediately.
app.use(
  compression({
    filter: (req, res) => {
      if (req.path === "/mcp") return false;
      const contentType = res.getHeader("Content-Type");
      if (typeof contentType === "string" && contentType.includes("text/event-stream")) {
        return false;
      }
      return compression.filter(req, res);
    },
  }),
);

// ── Security Headers ─────────────────────────────────────────────────────────
app.use(helmet({
  // Allow SSE connections and inline scripts for MCP
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" },
}));

// ── Rate Limiting ────────────────────────────────────────────────────────────
// General API rate limit: 200 requests per 15 minutes per IP (applied to app routes below)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later." },
});

// Stricter limit on MCP endpoints: 60 requests per minute per IP
const mcpLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "MCP rate limit exceeded. Please slow down." },
});
app.use("/mcp", mcpLimiter);

// Strict limit on OAuth token endpoint: 10 requests per minute per IP
const oauthLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many token requests. Please try again later." },
});
app.use("/oauth", oauthLimiter);

// ── Webhook routes (must be mounted BEFORE express.json()) ───────────────────
// The Privy webhook uses express.raw() internally to capture the raw body for
// Svix signature verification — express.json() must NOT have run first.
app.use("/api/webhooks", privyWebhookRoutes);

// ── Global body parsers ──────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Health check ─────────────────────────────────────────────────────────────
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/health/ready", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.status(200).json({ status: "ready" });
  } catch (err) {
    console.error("[health/ready] Database readiness check failed:", err);
    res.status(503).json({ status: "degraded" });
  }
});

// ── MCP Protocol Routes (Claude / ChatGPT Remote MCP) ────────────────────────
import { handleMcpRequest, handleMcpMessages } from "./mcp/index.js";
// `/mcp` serves SSE (GET) + Streamable HTTP (POST), covered by mcpLimiter above.
app.all("/mcp", handleMcpRequest);
app.get("/", (_req, res) => res.json({ name: "Corre Backend & MCP", status: "ok", mcpEndpoint: "/mcp" }));
// Legacy SSE message endpoint (POST /mcp/messages?sessionId=...)
app.post("/mcp/messages", handleMcpMessages);

// ── OAuth 2.0 Discovery & Protected Resource Metadata (RFC 8414 & RFC 9728) ─
const getAuthServerMetadata = (req: express.Request) => {
  const host = req.headers.host || "localhost:4000";
  const protocol = req.headers["x-forwarded-proto"] || (host.includes("localhost") ? "http" : "https");
  let backendUrl = `${protocol}://${host}`;
  if (process.env.NODE_ENV === "production") {
    backendUrl = "https://mcp.corre.bond";
  }

  return {
    issuer: backendUrl,
    authorization_endpoint: `${backendUrl}/oauth/authorize`,
    token_endpoint: `${backendUrl}/oauth/token`,
    registration_endpoint: `${backendUrl}/oauth/register`,
    scopes_supported: ["openid", "profile", "email"],
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"],
    code_challenge_methods_supported: ["S256", "plain"],
    token_endpoint_auth_methods_supported: ["none"],
  };
};

const getOpenIdMetadata = (req: express.Request) => {
  const host = req.headers.host || "localhost:4000";
  const protocol = req.headers["x-forwarded-proto"] || (host.includes("localhost") ? "http" : "https");
  let backendUrl = `${protocol}://${host}`;
  if (process.env.NODE_ENV === "production") {
    backendUrl = "https://mcp.corre.bond";
  }

  return {
    issuer: backendUrl,
    authorization_endpoint: `${backendUrl}/oauth/authorize`,
    token_endpoint: `${backendUrl}/oauth/token`,
    registration_endpoint: `${backendUrl}/oauth/register`,
    ...(process.env.PRIVY_APP_ID
      ? { jwks_uri: `https://auth.privy.io/api/v1/apps/${process.env.PRIVY_APP_ID}/jwks.json` }
      : {}),
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    code_challenge_methods_supported: ["S256", "plain"],
    token_endpoint_auth_methods_supported: ["none"],
  };
};

const getProtectedResourceMetadata = (req: express.Request) => {
  const host = req.headers.host || "localhost:4000";
  const protocol = req.headers["x-forwarded-proto"] || (host.includes("localhost") ? "http" : "https");
  
  let mcpResourceUrl = `${protocol}://${host}/mcp`;
  let authServerUrl = `${protocol}://${host}`;
  if (process.env.NODE_ENV === "production") {
    mcpResourceUrl = "https://mcp.corre.bond";
    authServerUrl = "https://mcp.corre.bond";
  }

  return {
    resource: mcpResourceUrl,
    authorization_servers: [authServerUrl],
    scopes_supported: ["openid", "profile", "email"],
    bearer_methods_supported: ["header"],
  };
};

const authServerPaths = [
  "/.well-known/oauth-authorization-server",
  "/.well-known/oauth-authorization-server/mcp",
  "/mcp/.well-known/oauth-authorization-server",
];

const openIdPaths = [
  "/.well-known/openid-configuration",
  "/.well-known/openid-configuration/mcp",
  "/mcp/.well-known/openid-configuration",
];

const protectedResourcePaths = [
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
  "/mcp/.well-known/oauth-protected-resource",
];

app.get(authServerPaths, (req, res) => res.json(getAuthServerMetadata(req)));
app.get(openIdPaths, (req, res) => res.json(getOpenIdMetadata(req)));
app.get(protectedResourcePaths, (req, res) => res.json(getProtectedResourceMetadata(req)));

// ── OAuth 2.0 Routes (/oauth/authorize, /oauth/register, /oauth/code, /oauth/token) ─
app.use("/oauth", oauthRoutes);
app.post("/mcp/oauth/register", oauthLimiter, handleOAuthRegister);

// ── Application routes ───────────────────────────────────────────────────────
app.use("/users", apiLimiter, userRoutes);
app.use("/transactions", apiLimiter, transactionRoutes);
app.use("/savings-activity", apiLimiter, savingsRoutes);
app.use("/stocks", apiLimiter, stockRoutes);
app.use("/sunrise", apiLimiter, sunriseRoutes);
app.use("/withdrawals", apiLimiter, withdrawalRoutes);
app.use("/gas-sponsorship", apiLimiter, gasSponsorshipRoutes);
app.use("/paj-session", apiLimiter, pajSessionRoutes);
app.use("/lulo", apiLimiter, luloRoutes);
app.use("/market", apiLimiter, marketProxyRoutes);
app.use("/paj-ramp", apiLimiter, pajRampRoutes);
app.use("/notifications", apiLimiter, notificationRoutes);
app.use("/investments/private-market", apiLimiter, privateMarketRoutes);
app.use("/admin", apiLimiter, adminRoutes);
app.use("/rpc", rpcRoutes);

// ── Third-party integration routes ───────────────────────────────────────────
app.use("/api/webhooks", heliusWebhookRoutes);
app.use("/webhook/paj-ramp", apiLimiter, pajWebhookRoutes);

// ── Backward-compatible route aliases ────────────────────────────────────────
// These preserve the original URL paths so the frontend doesn't need changes.
import { getStockHistory, getStockHoldings, createStockPurchase, createStockSale } from "./controllers/stockController.js";
import { validateBody } from "./lib/validate.js";
import { cacheResponse } from "./lib/responseCache.js";
import { StockTradeSchema } from "./schemas/index.js";
import {
  requirePrivyAuth,
  requireMatchingBodyUser,
  requireMatchingParamUser,
} from "./middleware/privyAuth.js";

app.get("/stock-history/:privyUserId", apiLimiter, requirePrivyAuth, requireMatchingParamUser("privyUserId"), cacheResponse(30_000), getStockHistory);
app.get("/stock-holdings/:privyUserId", apiLimiter, requirePrivyAuth, requireMatchingParamUser("privyUserId"), cacheResponse(10_000), getStockHoldings);
app.post("/stock-purchases", apiLimiter, requirePrivyAuth, validateBody(StockTradeSchema), requireMatchingBodyUser("privyUserId"), createStockPurchase);
app.post("/stock-sales", apiLimiter, requirePrivyAuth, validateBody(StockTradeSchema), requireMatchingBodyUser("privyUserId"), createStockSale);

// ── Global Error Handler ─────────────────────────────────────────────────────
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (res.headersSent) {
      return next(err);
    }

    const errObj = err as { status?: number; statusCode?: number; type?: string; message?: string };
    const message = errObj?.message || "Internal server error";

    if (errObj?.type === "entity.parse.failed") {
      res.status(400).json({ error: "Malformed JSON request body" });
      return;
    }

    if (message.startsWith("CORS:")) {
      res.status(403).json({ error: message });
      return;
    }

    const status =
      typeof errObj?.status === "number" && errObj.status >= 400 && errObj.status < 600
        ? errObj.status
        : typeof errObj?.statusCode === "number" && errObj.statusCode >= 400 && errObj.statusCode < 600
          ? errObj.statusCode
          : 500;

    console.error("[server] Unhandled Express error:", err);
    res.status(status).json({
      error: status >= 500 ? "Internal server error" : message,
    });
  },
);

process.on("unhandledRejection", (reason) => {
  console.error("[server] Unhandled Promise Rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[server] Uncaught Exception:", err);
});

import { processAutomatedBackgroundWithdrawalClaims } from "./services/privyWalletService.js";

// ── Bootstrap & Graceful Shutdown ────────────────────────────────────────────
async function startServer(): Promise<void> {
  await runMigrations();

  const server = app.listen(port, () => {
    console.log(`Backend server listening on port ${port}`);
  });

  // ── Background Auto-Claim Worker ───────────────────────────────────────────
  // Scans pending withdrawals whose 24h cooldown has expired every 5 minutes and auto-claims them into the user's wallet
  const autoClaimTimer = setInterval(() => {
    processAutomatedBackgroundWithdrawalClaims().catch((err) =>
      console.error("[AutoClaimWorker] Background interval error:", err)
    );
  }, 5 * 60 * 1000);
  autoClaimTimer.unref();

  let isShuttingDown = false;
  const shutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[server] Received ${signal}, shutting down gracefully...`);

    clearInterval(autoClaimTimer);

    server.close(async (closeErr) => {
      if (closeErr) {
        console.error("[server] Error closing HTTP server:", closeErr);
      }
      try {
        await pool.end();
      } catch (poolErr) {
        console.error("[server] Error closing DB pool:", poolErr);
      }
      process.exit(closeErr ? 1 : 0);
    });
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

startServer().catch((err) => {
  console.error("[migrations] Fatal error during schema bootstrap:", err);
  process.exit(1);
});
