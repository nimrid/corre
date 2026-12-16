import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePrivy, useSigners } from "@privy-io/react-auth";
import { toast } from "sonner";
import {
  Bot,
  Check,
  Code2,
  Copy,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import Navigation from "@/components/Navigation";
import Footer from "@/components/Footer";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const MCP_ENDPOINT = "https://mcp.corre.bond";

const CLAUDE_CONFIG_JSON = `{
  "mcpServers": {
    "corre-yield-hub": {
      "url": "https://mcp.corre.bond"
    }
  }
}`;

interface PrivyLinkedAccountLike {
  type?: string;
  chainType?: string;
  chain_type?: string;
  address?: string;
  walletClientType?: string;
  delegated?: boolean;
}

const CodeBlock = ({ code, label = "Copy" }: { code: string; label?: string }) => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success("Copied to clipboard");
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  return (
    <div className="relative group">
      <div className="absolute right-2.5 top-2.5 z-10">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleCopy()}
          className="h-7 rounded-full border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted transition-colors gap-1.5"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5 text-muted-foreground" />
          )}
          <span>{copied ? "Copied" : label}</span>
        </Button>
      </div>
      <pre className="rounded-xl border border-border bg-muted p-4 pr-24 overflow-x-auto text-xs sm:text-sm text-foreground font-mono tabular-nums leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
};

const AIGuide = () => {
  const { authenticated, user } = usePrivy();
  const { addSigners } = useSigners();

  const [endpointCopied, setEndpointCopied] = useState(false);
  const [authorizing, setAuthorizing] = useState(false);
  const [justAuthorized, setJustAuthorized] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const endpointTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (endpointTimerRef.current !== null) {
        window.clearTimeout(endpointTimerRef.current);
      }
    };
  }, []);

  const solWallet = useMemo<PrivyLinkedAccountLike | undefined>(() => {
    const accounts = (user?.linkedAccounts ?? []) as PrivyLinkedAccountLike[];
    return accounts.find(
      (a) =>
        (a.type === "wallet" || a.type === "solana") &&
        (a.chainType === "solana" ||
          a.chain_type === "solana" ||
          (Boolean(a.address) && !a.address?.startsWith("0x"))) &&
        a.walletClientType === "privy",
    );
  }, [user?.linkedAccounts]);

  useEffect(() => {
    setJustAuthorized(false);
    setAuthError(null);
  }, [authenticated, solWallet?.address]);

  const needsDelegation = Boolean(
    authenticated && solWallet && !solWallet.delegated && !justAuthorized,
  );
  const isAuthorized = Boolean(
    authenticated && solWallet && (solWallet.delegated || justAuthorized),
  );

  const handleCopyEndpoint = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(MCP_ENDPOINT);
      setEndpointCopied(true);
      toast.success("Endpoint copied", {
        description: MCP_ENDPOINT,
      });
      if (endpointTimerRef.current !== null) {
        window.clearTimeout(endpointTimerRef.current);
      }
      endpointTimerRef.current = window.setTimeout(() => {
        setEndpointCopied(false);
      }, 2000);
    } catch {
      toast.error("Could not copy endpoint URL");
    }
  }, []);

  const handleAuthorizeAgent = useCallback(async () => {
    if (authorizing) return;
    setAuthError(null);

    if (!solWallet?.address) {
      const msg = "No embedded Solana wallet found on your account.";
      setAuthError(msg);
      toast.error("Authorization unavailable", { description: msg });
      return;
    }

    if (typeof addSigners !== "function") {
      const msg = "Your session does not support signer delegation.";
      setAuthError(msg);
      toast.error("Authorization unavailable", { description: msg });
      return;
    }

    const signerId = (
      import.meta.env.VITE_PRIVY_SIGNER_ID as string | undefined
    )?.trim();

    if (!signerId) {
      const msg = "Privy signer configuration is missing (VITE_PRIVY_SIGNER_ID).";
      setAuthError(msg);
      toast.error("Authorization unavailable", { description: msg });
      return;
    }

    setAuthorizing(true);
    try {
      await addSigners({
        address: solWallet.address,
        signers: [{ signerId }],
      });
      setJustAuthorized(true);
      toast.success("AI Agent authorized", {
        description:
          "ChatGPT, Claude, and Cursor can now run transactions you approve in chat.",
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Please try again.";
      setAuthError(message);
      toast.error("Authorization failed", {
        description: message,
      });
    } finally {
      setAuthorizing(false);
    }
  }, [authorizing, solWallet, addSigners]);

  const guideContent = (
    <div className="space-y-6">
      {/* Editorial Header */}
      <header className="space-y-2">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
          AI AUTOPILOT · MCP
        </p>
        <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
          AI Autopilot
        </h1>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Connect ChatGPT, Claude, or Cursor to inspect your portfolio, compare savings yields, and execute trades hands-free.
        </p>
      </header>

      {/* Inline Authorize AI Agent Card (authenticated + needs delegation) */}
      {needsDelegation && (
        <section
          aria-label="Authorize AI Agent"
          className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted text-foreground">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Authorize AI Agent
                </h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Grant signing permission to your Corre wallet so your connected assistant can execute trades and savings moves you approve in chat.
                </p>
              </div>
            </div>

            <Button
              type="button"
              onClick={() => void handleAuthorizeAgent()}
              disabled={authorizing}
              className="self-start sm:self-center shrink-0 rounded-full bg-primary px-5 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              {authorizing ? "Authorizing..." : "Authorize AI Agent"}
            </Button>
          </div>

          {authError && (
            <p className="text-xs text-destructive border-t border-border pt-3">
              {authError}
            </p>
          )}
        </section>
      )}

      {/* Calm Authorized Status Strip */}
      {isAuthorized && (
        <div className="rounded-2xl border border-border bg-card px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0"
              aria-hidden="true"
            />
            <p className="text-xs sm:text-sm text-foreground font-medium truncate">
              AI Agent authorized
            </p>
            <span className="hidden sm:inline text-xs text-muted-foreground truncate">
              · Ready for ChatGPT, Claude, and Cursor
            </span>
          </div>
          <span className="font-mono text-[11px] text-muted-foreground shrink-0">
            Active
          </span>
        </div>
      )}

      {/* Live Endpoint Copy Bar */}
      <section
        aria-label="Live MCP endpoint"
        className="rounded-2xl border border-border bg-brand-bg p-5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            <span
              className="h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400"
              aria-hidden="true"
            />
            LIVE MCP ENDPOINT
          </span>
          <span className="font-mono text-[11px] text-muted-foreground">
            SSE
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2.5">
          <code className="font-mono tabular-nums text-xs sm:text-sm text-foreground break-all">
            {MCP_ENDPOINT}
          </code>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleCopyEndpoint()}
            className="self-start sm:self-auto h-8 shrink-0 rounded-full border-border bg-background px-3.5 text-xs font-medium text-foreground hover:bg-muted transition-colors gap-1.5"
          >
            {endpointCopied ? (
              <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-muted-foreground" />
            )}
            <span>{endpointCopied ? "Copied" : "Copy URL"}</span>
          </Button>
        </div>
      </section>

      {/* Tabbed Setup Guide */}
      <section
        aria-label="Client setup instructions"
        className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-6"
      >
        <Tabs defaultValue="chatgpt" className="w-full space-y-6">
          <TabsList className="grid w-full grid-cols-3 h-auto rounded-full border border-border bg-muted p-1">
            <TabsTrigger
              value="chatgpt"
              className="rounded-full py-2 text-xs sm:text-sm font-medium text-muted-foreground transition-colors data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm"
            >
              ChatGPT
            </TabsTrigger>
            <TabsTrigger
              value="claude"
              className="rounded-full py-2 text-xs sm:text-sm font-medium text-muted-foreground transition-colors data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm"
            >
              Claude
            </TabsTrigger>
            <TabsTrigger
              value="cursor"
              className="rounded-full py-2 text-xs sm:text-sm font-medium text-muted-foreground transition-colors data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm"
            >
              Cursor
            </TabsTrigger>
          </TabsList>

          {/* ChatGPT Tab */}
          <TabsContent value="chatgpt" className="mt-0 space-y-5 text-sm leading-relaxed text-muted-foreground">
            <div className="flex items-center gap-2.5 text-foreground">
              <Sparkles className="h-4 w-4 text-muted-foreground shrink-0" />
              <h2 className="text-base font-semibold tracking-tight">
                ChatGPT Developer Mode &amp; Connectors
              </h2>
            </div>

            <p>
              ChatGPT supports remote MCP connectors over SSE. Connect directly to Corre&apos;s live endpoint:
            </p>

            <ol className="list-decimal pl-5 space-y-2.5">
              <li>
                In ChatGPT, open{" "}
                <strong className="font-medium text-foreground">
                  Settings → Security &amp; Login
                </strong>{" "}
                and turn on{" "}
                <strong className="font-medium text-foreground">
                  Developer mode
                </strong>
                .
              </li>
              <li>
                Open{" "}
                <strong className="font-medium text-foreground">
                  Connectors
                </strong>{" "}
                from Advanced Settings or the{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                  +
                </code>{" "}
                menu in your composer.
              </li>
              <li>
                Select{" "}
                <strong className="font-medium text-foreground">
                  Add MCP Server / Connector
                </strong>
                .
              </li>
              <li>
                Choose{" "}
                <strong className="font-medium text-foreground">SSE</strong>{" "}
                and paste the production endpoint:
              </li>
            </ol>

            <CodeBlock code={MCP_ENDPOINT} label="Copy URL" />

            <div className="rounded-xl border border-border bg-background p-4 space-y-2">
              <p className="text-xs font-medium text-foreground">
                Available tools once connected
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  "list_available_stocks",
                  "get_user_portfolio",
                  "prepare_buy_stock",
                  "get_savings_yield",
                ].map((tool) => (
                  <code
                    key={tool}
                    className="rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground"
                  >
                    {tool}
                  </code>
                ))}
              </div>
            </div>
          </TabsContent>

          {/* Claude Tab */}
          <TabsContent value="claude" className="mt-0 space-y-6 text-sm leading-relaxed text-muted-foreground">
            <div className="flex items-center gap-2.5 text-foreground">
              <Bot className="h-4 w-4 text-muted-foreground shrink-0" />
              <h2 className="text-base font-semibold tracking-tight">
                Claude Connectors &amp; Claude Desktop
              </h2>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-medium text-foreground">
                Option A — Claude App Settings
              </h3>
              <ol className="list-decimal pl-5 space-y-2">
                <li>
                  Open Claude and go to{" "}
                  <strong className="font-medium text-foreground">
                    Settings → Integrations / Connectors
                  </strong>
                  .
                </li>
                <li>
                  Click{" "}
                  <strong className="font-medium text-foreground">
                    Add Custom MCP Connector
                  </strong>
                  .
                </li>
                <li>
                  Paste{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                    {MCP_ENDPOINT}
                  </code>{" "}
                  and save.
                </li>
              </ol>
            </div>

            <div className="space-y-3 border-t border-border pt-5">
              <h3 className="text-sm font-medium text-foreground">
                Option B — Config file (
                <code className="font-mono text-xs text-muted-foreground">
                  claude_desktop_config.json
                </code>
                )
              </h3>
              <CodeBlock code={CLAUDE_CONFIG_JSON} label="Copy JSON" />
            </div>
          </TabsContent>

          {/* Cursor Tab */}
          <TabsContent value="cursor" className="mt-0 space-y-6 text-sm leading-relaxed text-muted-foreground">
            <div className="flex items-center gap-2.5 text-foreground">
              <Code2 className="h-4 w-4 text-muted-foreground shrink-0" />
              <h2 className="text-base font-semibold tracking-tight">
                Cursor &amp; Windsurf IDE
              </h2>
            </div>

            <p>
              In{" "}
              <strong className="font-medium text-foreground">
                Cursor Settings → Features → MCP
              </strong>
              , select{" "}
              <strong className="font-medium text-foreground">
                Add New Server
              </strong>{" "}
              and enter these values:
            </p>

            <dl className="grid gap-2.5 rounded-xl border border-border bg-background p-4 text-xs sm:text-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <dt className="text-muted-foreground">Name</dt>
                <dd>
                  <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs text-foreground">
                    corre-yield-hub
                  </code>
                </dd>
              </div>
              <div className="h-px bg-border" />
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <dt className="text-muted-foreground">Type</dt>
                <dd>
                  <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs text-foreground">
                    sse
                  </code>
                </dd>
              </div>
              <div className="h-px bg-border" />
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <dt className="text-muted-foreground">URL</dt>
                <dd>
                  <code className="rounded bg-muted px-2 py-0.5 font-mono text-xs text-foreground">
                    {MCP_ENDPOINT}
                  </code>
                </dd>
              </div>
            </dl>

            <div className="space-y-3 border-t border-border pt-5">
              <div className="flex items-center gap-2 text-foreground">
                <Terminal className="h-4 w-4 text-muted-foreground shrink-0" />
                <h3 className="text-sm font-medium">
                  Other MCP clients (Goose, Raycast, Open-WebUI)
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Point any SSE-compatible MCP client directly at our production endpoint:
              </p>
              <CodeBlock code={MCP_ENDPOINT} label="Copy URL" />
            </div>
          </TabsContent>
        </Tabs>
      </section>
    </div>
  );

  if (authenticated) {
    return (
      <AppShell subtitle="AI Autopilot" maxWidth="narrow">
        {guideContent}
      </AppShell>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <Navigation />
      <main className="flex-1 max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-24 pb-16 w-full">
        {guideContent}
      </main>
      <Footer />
    </div>
  );
};

export default AIGuide;
