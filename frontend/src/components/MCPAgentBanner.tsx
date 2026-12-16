import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const MCP_PRODUCTION_URL = "https://mcp.corre.bond";

const CLAUDE_SSE_CONFIG = `{
  "mcpServers": {
    "corre-yield-hub": {
      "url": "https://mcp.corre.bond"
    }
  }
}`;

export const MCPAgentBanner = () => {
  const navigate = useNavigate();
  const [modalOpen, setModalOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }
      copyTimeoutRef.current = window.setTimeout(() => {
        setCopiedKey(null);
      }, 2000);
    } catch {
      // Clipboard access unavailable; leave button state unchanged.
    }
  };

  return (
    <>
      <section
        aria-label="AI Autopilot MCP connection"
        className="rounded-2xl border border-border bg-brand-bg p-6 space-y-4 transition-colors hover:border-foreground/20"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            AI AUTOPILOT · MCP
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground">
            <span
              className="h-1.5 w-1.5 rounded-full bg-emerald-700 dark:bg-emerald-400"
              aria-hidden="true"
            />
            mcp.corre.bond
          </span>
        </div>

        <div className="space-y-2">
          <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground leading-tight">
            Run Corre inside ChatGPT &amp; Claude
          </h2>
          <p className="text-sm text-muted-foreground leading-relaxed line-clamp-2">
            Check your portfolio, track savings yields, and trade US stocks hands-free from ChatGPT, Claude, or Cursor.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            onClick={() => setModalOpen(true)}
            className="rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Connect Assistant
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => navigate("/ai-guide")}
            className="rounded-full border-border bg-card px-4 text-xs font-medium text-foreground hover:bg-muted transition-colors gap-1"
          >
            Setup Guide
            <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </div>
      </section>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-lg rounded-2xl border border-border bg-card p-6 text-foreground shadow-lg">
          <DialogHeader className="space-y-1.5 text-left">
            <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
              AI AUTOPILOT · MCP
            </p>
            <DialogTitle className="font-serif text-2xl font-normal tracking-tight text-foreground">
              Connect live MCP endpoint
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Connect ChatGPT, Claude, or Cursor to your Corre portfolio using our production endpoint.
            </DialogDescription>
          </DialogHeader>

          <Tabs defaultValue="chatgpt" className="w-full pt-2">
            <TabsList className="grid w-full grid-cols-2 rounded-full border border-border bg-muted p-1">
              <TabsTrigger
                value="chatgpt"
                className="rounded-full text-xs font-medium text-muted-foreground transition-colors data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm"
              >
                ChatGPT Connectors
              </TabsTrigger>
              <TabsTrigger
                value="claude"
                className="rounded-full text-xs font-medium text-muted-foreground transition-colors data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm"
              >
                Claude / Cursor
              </TabsTrigger>
            </TabsList>

            <TabsContent value="chatgpt" className="space-y-3 pt-4">
              <p className="text-xs leading-relaxed text-muted-foreground">
                In ChatGPT Settings or Developer Connectors, enter your live production MCP server URL:
              </p>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted px-3 py-2.5 font-mono tabular-nums text-xs text-foreground">
                <span className="truncate">{MCP_PRODUCTION_URL}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleCopy(MCP_PRODUCTION_URL, "url")}
                  className="h-7 shrink-0 rounded-full px-2.5 text-xs font-sans font-medium text-foreground hover:bg-card transition-colors gap-1.5"
                >
                  {copiedKey === "url" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                  )}
                  {copiedKey === "url" ? "Copied" : "Copy URL"}
                </Button>
              </div>

              <div className="rounded-xl border border-border bg-background p-4 text-xs text-muted-foreground space-y-2">
                <p className="font-medium text-foreground">ChatGPT connection steps</p>
                <ol className="list-decimal space-y-1.5 pl-4 leading-relaxed">
                  <li>
                    Open <strong className="font-medium text-foreground">ChatGPT Settings → Security &amp; Login → Developer Mode</strong> (or Connectors).
                  </li>
                  <li>
                    Select <strong className="font-medium text-foreground">Add MCP Server / Connector</strong>.
                  </li>
                  <li>
                    Set Protocol to <strong className="font-medium text-foreground">SSE</strong> and paste{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                      {MCP_PRODUCTION_URL}
                    </code>
                    .
                  </li>
                  <li>Save and start asking ChatGPT about your portfolio.</li>
                </ol>
              </div>
            </TabsContent>

            <TabsContent value="claude" className="space-y-3 pt-4">
              <div className="rounded-xl border border-border bg-background p-4 text-xs text-muted-foreground space-y-2">
                <p className="font-medium text-foreground">Claude connectors setup</p>
                <ol className="list-decimal space-y-1.5 pl-4 leading-relaxed">
                  <li>
                    In Claude, open <strong className="font-medium text-foreground">Settings → Integrations / Connectors</strong>.
                  </li>
                  <li>
                    Select <strong className="font-medium text-foreground">Add Custom MCP Connector</strong> and paste{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                      {MCP_PRODUCTION_URL}
                    </code>
                    .
                  </li>
                </ol>
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2 text-xs font-medium text-foreground">
                  <span>
                    Or config file{" "}
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                      claude_desktop_config.json
                    </code>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleCopy(CLAUDE_SSE_CONFIG, "sse")}
                    className="h-7 shrink-0 rounded-full px-2.5 text-xs font-medium text-foreground hover:bg-muted transition-colors gap-1.5"
                  >
                    {copiedKey === "sse" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                    )}
                    {copiedKey === "sse" ? "Copied" : "Copy JSON"}
                  </Button>
                </div>

                <pre className="overflow-x-auto rounded-xl border border-border bg-muted p-3.5 font-mono tabular-nums text-xs leading-relaxed text-foreground">
                  <code>{CLAUDE_SSE_CONFIG}</code>
                </pre>
              </div>
            </TabsContent>
          </Tabs>

          <div className="mt-2 flex items-center justify-end gap-2 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full border-border bg-background text-xs font-medium text-foreground hover:bg-muted transition-colors"
              onClick={() => {
                setModalOpen(false);
                navigate("/ai-guide");
              }}
            >
              Full Setup Guide
            </Button>
            <Button
              type="button"
              size="sm"
              className="rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
              onClick={() => setModalOpen(false)}
            >
              Done
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default MCPAgentBanner;
