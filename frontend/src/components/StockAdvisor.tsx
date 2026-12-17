import { useState } from "react";
import { Bot, Send, AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";
import { fetchStockAdvice, Message } from "@/services/aiService";
import type { SunriseStockItem } from "@/services/sunriseService";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const STOCK_QUESTIONS = [
  "What is your primary investment goal? (e.g., retirement, short-term gains, buying a house)",
  "How long do you plan to hold your investments?",
  "How would you describe your risk tolerance on a scale of 1-10?",
  "Are there specific sectors you are interested in? (e.g., tech, healthcare, energy)",
];

interface StockAdvisorProps {
  stocks?: SunriseStockItem[];
}

const StockAdvisor = ({ stocks }: StockAdvisorProps) => {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content:
        "Hello! I am Corre AI, your personal stock advisor. To get started, you can either ask me a question directly or answer a few quick questions so I can understand your profile.",
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const handleSend = async (text: string) => {
    if (!text.trim()) return;

    const newMessages: Message[] = [...messages, { role: "user", content: text }];
    setMessages(newMessages);
    setInput("");
    setLoading(true);

    try {
      // Slicing out the first default greeting from the array so it's a valid chat flow
      const apiMessages = newMessages.slice(1);
      const assistantRawMsg = await fetchStockAdvice(apiMessages, stocks);
      setMessages((prev) => [...prev, { role: "assistant", content: assistantRawMsg }]);
    } catch (error: any) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: `Error: ${error.message}` },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const fillQuestion = (q: string) => {
    setInput(q);
  };

  return (
    <div className="rounded-2xl border border-border bg-card overflow-hidden flex flex-col">
      <button
        type="button"
        className="flex items-center justify-between gap-4 p-4 sm:p-5 bg-brand-bg hover:bg-muted/60 transition-colors w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="bg-primary/10 border border-border p-2.5 rounded-xl shrink-0">
            <Bot className="w-4 h-4 text-primary" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
              AI ADVISOR
            </p>
            <h3 className="text-sm sm:text-base font-medium text-foreground">
              Corre AI Advisor
            </h3>
            <p className="text-xs text-muted-foreground truncate">
              Personalized US equity insights based on your goals
            </p>
          </div>
        </div>
        <div className="shrink-0 text-muted-foreground">
          {isOpen ? (
            <ChevronUp className="w-5 h-5" />
          ) : (
            <ChevronDown className="w-5 h-5" />
          )}
        </div>
      </button>

      {isOpen && (
        <div className="flex flex-col h-[500px] border-t border-border relative">
          <div className="bg-amber-500/10 border-b border-amber-500/20 p-3 flex gap-2 items-start shrink-0">
            <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-300 mt-0.5 shrink-0" />
            <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
              <strong>Disclaimer:</strong> Corre AI provides automated guidance and information, not personalized financial advice. Investing in stocks involves significant risk, including loss of principal. Always do your own research or consult a certified professional before investing.
            </p>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((msg, i) => (
              <div
                key={i}
                className={`flex flex-col max-w-[85%] ${
                  msg.role === "user" ? "ml-auto items-end" : "mr-auto items-start"
                }`}
              >
                <div
                  className={`px-4 py-3 rounded-2xl text-sm ${
                    msg.role === "user"
                      ? "bg-primary text-primary-foreground rounded-tr-sm"
                      : "bg-muted/70 text-foreground border border-border rounded-tl-sm"
                  }`}
                >
                  {msg.role === "assistant" ? (
                    <div className="prose dark:prose-invert prose-sm max-w-none">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {msg.content}
                      </ReactMarkdown>
                    </div>
                  ) : (
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  )}
                </div>
              </div>
            ))}
            {loading && (
              <div className="mr-auto items-start flex">
                <div className="px-4 py-3 rounded-2xl bg-muted/70 text-foreground border border-border rounded-tl-sm flex space-x-1">
                  <span className="w-2 h-2 rounded-full bg-muted-foreground/50 animate-bounce" />
                  <span className="w-2 h-2 rounded-full bg-muted-foreground/50 animate-bounce delay-75" />
                  <span className="w-2 h-2 rounded-full bg-muted-foreground/50 animate-bounce delay-150" />
                </div>
              </div>
            )}
          </div>

          <div className="shrink-0 p-3 bg-muted/30 border-t border-border">
            <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-none">
              {STOCK_QUESTIONS.map((q, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => fillQuestion(q)}
                  className="whitespace-nowrap rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                >
                  {q.length > 30 ? q.slice(0, 30) + "..." : q}
                </button>
              ))}
            </div>
            <div className="relative mt-1">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSend(input);
                }}
                className="w-full bg-background border border-border rounded-xl pl-4 pr-12 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                placeholder="Ask Corre AI or answer a prompt..."
              />
              <button
                type="button"
                onClick={() => handleSend(input)}
                disabled={loading || !input.trim()}
                aria-label="Send message"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StockAdvisor;
