import { US_STOCK_TOKENS } from "@/config/usStockTokens";
import { apiFetch } from "@/services/apiClient";
import type { SunriseStockItem } from "@/services/sunriseService";

export interface Message {
  role: "user" | "assistant" | "system";
  content: string;
}

function buildSystemPrompt(stocks?: SunriseStockItem[]): string {
  const list =
    stocks && stocks.length > 0
      ? stocks.map((t) => `- ${t.displayName} (Ticker: ${t.symbol})`).join("\n")
      : US_STOCK_TOKENS.map((t) => `- ${t.name} (Ticker: ${t.symbol})`).join("\n");

  return `You are Corre AI, a helpful and professional stock market advisor. Keep responses formatted with markdown, clear, and concise. IMPORTANT: Users can only invest in the following 1:1 backed Sunrise tokenized US stocks on our platform. Whenever suggesting stocks, ONLY mention ones clearly available in this list to ensure actionable advice on our platform:\n${list}`;
}

export const fetchStockAdvice = async (
  chatMessages: Message[],
  stocks?: SunriseStockItem[],
): Promise<string> => {
  const response = await apiFetch("/ai/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "llama-3.1-8b-instant",
      messages: [
        {
          role: "system",
          content: buildSystemPrompt(stocks),
        },
        ...chatMessages,
      ],
      temperature: 1,
      max_completion_tokens: 1024,
      top_p: 1,
    }),
  });

  if (!response.ok) {
    throw new Error("Corre AI is unavailable. Please try again later.");
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || "I couldn't process that.";
};
