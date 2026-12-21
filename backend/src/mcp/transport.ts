import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Request, Response } from "express";

import { createMcpServer } from "./server.js";
import { verifyPrivyToken } from "./auth.js";
import { getMcpConnectorUrl, getMcpResourceUrl } from "./urls.js";

// ── Legacy SSE Transport (GET /mcp → stream, POST /mcp/messages → RPC) ───────
interface SessionEntry {
  server: Server;
  transport: SSEServerTransport;
  // Mutable holder so initial unauthenticated → authenticated OAuth upgrade is
  // visible to the already-connected server's tool handler (via getter closure).
  authToken?: string;
  lastActivity: number;
}

const MAX_SSE_SESSIONS = 200;
const SSE_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const sessions = new Map<string, SessionEntry>();

const sseCleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [id, entry] of sessions.entries()) {
    if (now - entry.lastActivity > SSE_IDLE_TIMEOUT_MS) {
      sessions.delete(id);
      Promise.allSettled([entry.transport.close(), entry.server.close()]).catch(() => {});
    }
  }
}, 5 * 60 * 1000);
sseCleanupInterval.unref();

// ── Unified MCP Transport Handler (SSE + Streamable HTTP) ────────────────────
// Handles both the legacy SSE transport (GET → stream, POST /mcp/messages)
// and the modern Streamable HTTP transport (POST → single endpoint JSON-RPC).
// Claude Desktop/web/Code use Streamable HTTP; older clients use SSE.
export async function handleMcpRequest(req: Request, res: Response) {
  const method = req.method;

  // GET → legacy SSE transport (opens an event stream)
  if (method === "GET") {
    return handleMcpSse(req, res);
  }

  // POST → Streamable HTTP transport (stateless JSON-RPC)
  if (method === "POST") {
    try {
      const authToken = (req.headers.authorization || req.headers["x-privy-token"] || req.headers["x-user-token"]) as string | undefined;
      const connectorUrl = getMcpConnectorUrl(req);

      // ⚠️ COMPATIBILITY SHIM: the MCP SDK's Streamable HTTP transport strictly
      // rejects (406) any POST whose Accept header does not list BOTH
      // "application/json" AND "text/event-stream". Real hosts violate this:
      //   • ChatGPT's template/resource fetch sends only "application/json"
      //     → 406 → "Error loading app: Failed to fetch template".
      //   • Some proxies drop/rewrite Accept entirely.
      // We normalize the Accept header to satisfy the SDK. @hono/node-server
      // builds the Web Request from req.rawHeaders (not req.headers), so we must
      // patch the rawHeaders flat array directly. enableJsonResponse (below) means
      // non-streaming clients get a plain JSON body they can parse.
      const accept = String(req.headers["accept"] || "");
      if (!accept.includes("application/json") || !accept.includes("text/event-stream")) {
        // Mutate req.rawHeaders in place — it's a flat ['key1', 'val1', 'key2', ...] array.
        // Find the accept/Accept index and replace its value.
        const raw = req.rawHeaders;
        const acceptIdx = raw.findIndex((k, i) => i % 2 === 0 && k.toLowerCase() === "accept");
        if (acceptIdx >= 0) {
          raw[acceptIdx + 1] = "application/json, text/event-stream";
        } else {
          // No Accept header at all — append it.
          raw.push("Accept", "application/json, text/event-stream");
        }
      }

      // Stateless: create a fresh server + transport per POST, no session state.
      // sessionIdGenerator: undefined  → stateless mode (no Mcp-Session-Id).
      // enableJsonResponse: true       → return a single JSON response for
      //   request/response exchanges instead of forcing an SSE stream, which is
      //   what ChatGPT and simple JSON clients expect.
      const session = { authToken };
      const server = createMcpServer(() => session.authToken, connectorUrl);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });

      await server.connect(transport);

      // Clean up after the request completes
      res.on("close", async () => {
        try {
          await transport.close();
          await server.close();
        } catch (err) {
          console.error("[MCP] Cleanup error:", err);
        }
      });

      // Handle the JSON-RPC request (pass req, res, body)
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("[MCP] Streamable HTTP error:", err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
    return;
  }

  // Unsupported method
  res.status(405).json({ error: `Method ${method} not allowed` });
}

async function handleMcpSse(req: Request, res: Response) {
  try {
    if (sessions.size >= MAX_SSE_SESSIONS) {
      res.status(503).json({ error: "Too many active MCP SSE sessions" });
      return;
    }

    const authToken = ((req.headers.authorization || req.headers["x-privy-token"] || req.headers["x-user-token"]) as string | undefined)?.trim();
    // Derive the connector URL from the request (x-forwarded-* aware) so the
    // Claude widget domain hash matches the public URL the user connected with.
    const connectorUrl = getMcpConnectorUrl(req);
    const session: SessionEntry = {
      server: null as unknown as Server,
      transport: null as unknown as SSEServerTransport,
      authToken,
      lastActivity: Date.now(),
    };
    // Pass a getter that always reads the LATEST token from the session entry,
    // so an anonymous→authenticated OAuth bind is honored without rebinding.
    const server = createMcpServer(() => session.authToken, connectorUrl);
    const transport = new SSEServerTransport("/mcp/messages", res);
    session.server = server;
    session.transport = transport;

    await server.connect(transport);
    sessions.set(transport.sessionId, session);

    req.on("close", async () => {
      sessions.delete(transport.sessionId);
      try {
        await transport.close();
        await server.close();
      } catch (err) {
        console.error("[MCP] SSE cleanup error:", err);
      }
    });
  } catch (err) {
    console.error("[MCP] SSE connection error:", err);
    if (!res.headersSent) {
      res.status(500).json({ error: "Failed to establish MCP connection" });
    }
  }
}

export async function handleMcpMessages(req: Request, res: Response) {
  const sessionId = req.query.sessionId as string;

  if (!sessionId) {
    res.status(400).json({ error: "Missing required sessionId parameter" });
    return;
  }

  const session = sessions.get(sessionId);

  if (!session) {
    res.status(400).json({ error: "No active SSE session found for the provided sessionId" });
    return;
  }

  // 🔒 Bind token if session started anonymously, verify same-user token refresh,
  // or reject with 403 if a different user or invalid token is presented.
  const incomingToken = ((req.headers.authorization || req.headers["x-privy-token"] || req.headers["x-user-token"]) as string | undefined)?.trim();
  if (incomingToken) {
    if (session.authToken && incomingToken !== session.authToken) {
      const [existingUser, incomingUser] = await Promise.all([
        verifyPrivyToken(session.authToken),
        verifyPrivyToken(incomingToken),
      ]);
      if (
        existingUser &&
        incomingUser &&
        existingUser.privyUserId === incomingUser.privyUserId
      ) {
        console.log(`[MCP] Refreshed session token for ${incomingUser.privyUserId} (session ${sessionId.substring(0, 8)}...)`);
        session.authToken = incomingToken;
      } else {
        res.status(403).json({ error: "Session token mismatch" });
        return;
      }
    }
    if (!session.authToken) {
      console.log(`[MCP] Binding token for session ${sessionId.substring(0, 8)}...`);
      session.authToken = incomingToken;
    }
  }

  session.lastActivity = Date.now();

  // 🔒 Transport-level auth check for Claude (and any MCP client following the
  // standard spec). Only apply to protected tool calls — public tools (quotes,
  // rates) and meta operations (initialize, list) stay anonymous. When no valid
  // token is present for a protected tool, return HTTP 401 with the
  // WWW-Authenticate header. This triggers Claude Desktop/claude.ai's native
  // re-auth flow (walking the OAuth discovery chain).
  const body = req.body;
  const isToolCall = body?.method === "tools/call";
  const toolName = isToolCall ? body?.params?.name : null;
  const protectedTools = [
    "create_corre_user",
    "get_user_portfolio",
    "get_user_wallet",
    "prepare_buy_usdc_naira",
    "prepare_offramp_usdc",
    "prepare_transfer_usdc",
    "prepare_buy_stock",
    "prepare_sell_stock",
    "prepare_savings_deposit",
    "prepare_savings_withdraw",
    "execute_transaction",
    "get_user_referral_info",
    "get_pending_withdrawals",
    "paysh_call_api",
    "get_supported_banks",
    "validate_bank_account",
    "get_saved_bank_accounts",
    "save_bank_account",
    "get_offramp_order_status",
  ];

  if (isToolCall && toolName && protectedTools.includes(toolName) && !session.authToken) {
    const resourceMetadataUrl = `${getMcpResourceUrl().replace(/\/mcp$/, "")}/.well-known/oauth-protected-resource/mcp`;
    res.setHeader(
      "WWW-Authenticate",
      `Bearer error="invalid_token", ` +
      `error_description="Authentication required. Please sign in to your Corre account.", ` +
      `resource_metadata="${resourceMetadataUrl}", ` +
      `scope="openid profile email"`
    );
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  try {
    await session.transport.handlePostMessage(req, res, req.body);
  } catch (err) {
    console.error("[MCP] SSE message handling error:", err);
    if (!res.headersSent) {
      res.status(500).json({ error: "Failed to process MCP message" });
    }
  }
}
