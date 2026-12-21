import { useState, useCallback, useRef, useEffect } from "react";
import type {
  ConnectedStandardSolanaWallet,
  useSignTransaction,
} from "@privy-io/react-auth/solana";
import { toast } from "sonner";
import { apiFetch } from "@/services/apiClient";
import { getErrorMessage } from "@/services/solanaSponsorship";
import { useInvalidatePortfolioBalances } from "@/hooks/usePortfolioBalances";
import {
  executeSunriseOrder,
  fetchSunriseOrderByTx,
  requestSunriseQuote,
  SunriseClientError,
  type SunriseOrderStatus,
} from "@/services/sunriseService";
import { base64ToUint8Array, uint8ArrayToBase64, USDC_MINT, type TokenDetails } from "./stockDetailsUtils";

export type TradeDirection = "buy" | "sell";

export type ExecutionStage =
  | "idle"
  | "signing"
  | "submitted"
  | "open"
  | "filled"
  | "partially_filled"
  | "cancelled"
  | "refunded"
  | "failed";

export interface TradeDialogState {
  quoteLoading: boolean;
  quoteError: string | null;
  quoteNeedsRefresh: boolean;
  complianceBlocked: boolean;
  outAmount: string | null;
  outAmountRaw: string | null;
  requestId: string | null;
  routeName: string | null;
  providerRequestId: string | null;
  unsignedTx: string | null;
  lastValidBlockHeight: string | null;
  signedBySponsor: boolean;
  sponsorshipReason: string | null;
  integratorFeeBps: number | null;
  estimatedDurationMs: number | null;
  expiresAt: string | null;
  executeLoading: boolean;
  executionStage: ExecutionStage;
  executionStatusMessage: string | null;
  openTxHash: string | null;
  finalTxHash: string | null;
  executeError: string | null;
  executeSuccess: string | null;
}

type SignTransactionFn = ReturnType<typeof useSignTransaction>["signTransaction"];

type SolanaWalletCandidate = ConnectedStandardSolanaWallet & {
  walletClientType?: string;
  chainType?: string;
  chain?: string;
  getAddress?: () => Promise<string>;
};

interface JupiterOrderResponse {
  error?: string;
  message?: string;
  detail?: string;
  outAmount?: string;
  transaction?: string;
  requestId?: string;
  lastValidBlockHeight?: number | string | null;
}

interface JupiterExecuteResponse {
  signature?: string;
  txid?: string;
}

interface UseTradeDialogOptions {
  direction: TradeDirection;
  token: TokenDetails | null;
  isSunriseToken: boolean;
  wallets: ConnectedStandardSolanaWallet[];
  signTransaction: SignTransactionFn;
  user: { id: string } | null;
  usdcBalanceRaw: number | null;
  userShares: string | null;
  setUserShares: React.Dispatch<React.SetStateAction<string | null>>;
}

const INITIAL_STATE: TradeDialogState = {
  quoteLoading: false,
  quoteError: null,
  quoteNeedsRefresh: false,
  complianceBlocked: false,
  outAmount: null,
  outAmountRaw: null,
  requestId: null,
  routeName: null,
  providerRequestId: null,
  unsignedTx: null,
  lastValidBlockHeight: null,
  signedBySponsor: false,
  sponsorshipReason: null,
  integratorFeeBps: null,
  estimatedDurationMs: null,
  expiresAt: null,
  executeLoading: false,
  executionStage: "idle",
  executionStatusMessage: null,
  openTxHash: null,
  finalTxHash: null,
  executeError: null,
  executeSuccess: null,
};

const COMPLIANCE_BLOCK_CODES = new Set([
  "geo_blocked",
  "address_blocked",
  "trading_halted",
]);

function mapComplianceMessage(code?: string, fallback?: string): string {
  if (code === "geo_blocked") {
    return fallback || "Tokenized stock trading is not available in your jurisdiction.";
  }
  if (code === "address_blocked") {
    return fallback || "This wallet address is not eligible to place tokenized stock orders.";
  }
  if (code === "trading_halted") {
    return fallback || "Trading in this stock is currently halted. Please check back later.";
  }
  return fallback || "This trade is not currently permitted.";
}

function mapUnavailableRouteMessage(
  unavailableRoutes: Array<{ routeName: string; code: string; message: string }>,
): string {
  const rfq = unavailableRoutes.find((r) => r.routeName === "rfq-fill");
  if (rfq) {
    if (rfq.code === "market_closed") {
      return "US equity RFQ market is currently closed (open Sun 8:00 PM – Fri 8:00 PM ET). Please try again when trading resumes.";
    }
    if (rfq.code === "trading_paused" || rfq.code === "no_quote") {
      return "Quoting is temporarily paused (session transition or volatility halt). Please try again shortly.";
    }
    if (rfq.code === "insufficient_balance") {
      return "Insufficient balance in your wallet for this order.";
    }
    return rfq.message || "No RFQ quote is currently available for this stock.";
  }

  if (unavailableRoutes.length > 0) {
    return unavailableRoutes[0].message || "No trading route available right now.";
  }

  return "No quote available right now. Please try again shortly.";
}

/**
 * Unified hook for Buy and Sell trade flows.
 *
 * - For Sunrise tokens (`isSunriseToken === true`): uses backend `/sunrise/quotes`
 *   (with server-signed gas sponsorship & integrator fees) and `/sunrise/execute`
 *   (Solana v1 wire signing + idempotent RFQ status polling).
 * - For legacy non-Sunrise tokens: preserves Jupiter Ultra swap fallback so
 *   existing holders can always view and sell legacy shares.
 */
export function useTradeDialog(opts: UseTradeDialogOptions) {
  const {
    direction,
    token,
    isSunriseToken,
    wallets,
    signTransaction,
    user,
    usdcBalanceRaw,
    userShares,
    setUserShares,
  } = opts;

  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [state, setState] = useState<TradeDialogState>(INITIAL_STATE);
  const [quoteExpiresInSec, setQuoteExpiresInSec] = useState<number | null>(null);
  const invalidatePortfolioBalances = useInvalidatePortfolioBalances();

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quoteSeqRef = useRef(0);
  const executeLoadingRef = useRef(false);
  const isMountedRef = useRef(true);
  const activeAttemptIdRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      activeAttemptIdRef.current += 1;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  // Live 1-second quote expiry countdown (Sunrise quotes carry `expiresAt`)
  useEffect(() => {
    if (
      !open ||
      !state.expiresAt ||
      state.executeLoading ||
      state.executeSuccess ||
      state.quoteNeedsRefresh ||
      state.complianceBlocked
    ) {
      setQuoteExpiresInSec(null);
      return;
    }

    const expiryMs = Date.parse(state.expiresAt);
    if (Number.isNaN(expiryMs)) {
      setQuoteExpiresInSec(null);
      return;
    }

    const tick = () => {
      const remainingSec = Math.ceil((expiryMs - Date.now()) / 1000);
      if (remainingSec <= 0) {
        setQuoteExpiresInSec(0);
        setState((s) => {
          if (s.executeLoading || s.executeSuccess || s.quoteNeedsRefresh) return s;
          return {
            ...s,
            quoteNeedsRefresh: true,
            unsignedTx: null,
            quoteError: "This quote has expired. Refresh to get the latest price.",
          };
        });
      } else {
        setQuoteExpiresInSec(remainingSec);
      }
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [
    open,
    state.expiresAt,
    state.executeLoading,
    state.executeSuccess,
    state.quoteNeedsRefresh,
    state.complianceBlocked,
  ]);

  const resetQuoteState = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    quoteSeqRef.current += 1;
    activeAttemptIdRef.current += 1;
    executeLoadingRef.current = false;
    setState(INITIAL_STATE);
  }, []);

  const handleSetOpen = useCallback((nextOpen: boolean) => {
    if (!nextOpen) {
      activeAttemptIdRef.current += 1;
      executeLoadingRef.current = false;
    }
    setOpen(nextOpen);
  }, []);

  const openDialog = useCallback(() => {
    setOpen(true);
    setInput("");
    resetQuoteState();
  }, [resetQuoteState]);

  // ── Resolve taker address ─────────────────────────────────────────────────
  const resolveSolanaWallet = useCallback(():
    | SolanaWalletCandidate
    | undefined => {
    const match = wallets.find((w) => {
      const candidate = w as SolanaWalletCandidate;
      return (
        candidate.walletClientType === "solana" ||
        candidate.chainType === "solana" ||
        candidate.chain === "solana"
      );
    });
    return (match ?? wallets[0]) as SolanaWalletCandidate | undefined;
  }, [wallets]);

  const resolveTaker = useCallback(async (): Promise<string | undefined> => {
    const solWallet = resolveSolanaWallet();
    let takerAddress: string | undefined = solWallet?.address;
    if (!takerAddress && solWallet && typeof solWallet.getAddress === "function") {
      try {
        takerAddress = await solWallet.getAddress();
      } catch {
        takerAddress = undefined;
      }
    }
    return takerAddress;
  }, [resolveSolanaWallet]);

  // ── Fetch quote (Sunrise RFQ or Legacy Jupiter) ───────────────────────────
  const fetchQuoteForValue = useCallback(
    async (value: string, seq: number) => {
      const parsed = Number(value);
      if (!token || !value || Number.isNaN(parsed) || parsed <= 0) return;

      try {
        setState((s) => ({
          ...s,
          quoteLoading: true,
          quoteError: null,
          quoteNeedsRefresh: false,
        }));

        const takerAddress = await resolveTaker();
        if (seq !== quoteSeqRef.current) return;

        if (!takerAddress) {
          setState((s) => ({
            ...s,
            quoteError: "No Solana wallet found. Please connect your wallet.",
            quoteLoading: false,
          }));
          return;
        }

        const tokenDecimals =
          typeof token.decimals === "number" && !Number.isNaN(token.decimals)
            ? token.decimals
            : 6;

        let inputMint: string;
        let outputMint: string;
        let rawAmount: number;

        if (direction === "buy") {
          inputMint = USDC_MINT;
          outputMint = token.address;
          rawAmount = Math.round(parsed * 1_000_000); // USDC has 6 decimals
        } else {
          inputMint = token.address;
          outputMint = USDC_MINT;
          rawAmount = Math.round(parsed * 10 ** tokenDecimals);
        }

        if (rawAmount <= 0) {
          setState((s) => ({
            ...s,
            quoteError: "Amount is too small.",
            quoteLoading: false,
          }));
          return;
        }

        if (isSunriseToken) {
          // ── Sunrise RFQ Quote ────────────────────────────────────────────
          const approxUsd =
            direction === "buy"
              ? parsed
              : parsed * (token.usdPrice ?? 0);

          const quoteResp = await requestSunriseQuote({
            fromToken: inputMint,
            toToken: outputMint,
            fromAmount: String(rawAmount),
            fromAddress: takerAddress,
            toAddress: takerAddress,
            privyUserId: user?.id,
            amountUSD: Number.isFinite(approxUsd) ? approxUsd : 0,
            sponsorGas: true,
          });

          if (seq !== quoteSeqRef.current) return;

          const q = quoteResp.quote;
          if (!q) {
            const msg = mapUnavailableRouteMessage(quoteResp.unavailableRoutes ?? []);
            setState((s) => ({
              ...s,
              quoteError: msg,
              quoteLoading: false,
              outAmount: null,
              outAmountRaw: null,
              unsignedTx: null,
              requestId: null,
            }));
            return;
          }

          const outDecimals = direction === "buy" ? tokenDecimals : 6;
          const outNumber = Number(q.toAmount) / 10 ** outDecimals;

          setState((s) => ({
            ...s,
            quoteLoading: false,
            quoteError: null,
            quoteNeedsRefresh: false,
            outAmount: outNumber.toLocaleString(undefined, { maximumFractionDigits: 6 }),
            outAmountRaw: String(outNumber),
            requestId: q.quoteId,
            routeName: q.routeName,
            providerRequestId: q.providerRequestId ?? null,
            unsignedTx: q.transactionToSign ?? q.unsignedTransaction ?? null,
            signedBySponsor: Boolean(q.signedBySponsor),
            sponsorshipReason: quoteResp.sponsorshipReason ?? null,
            integratorFeeBps: q.integratorFee?.bps ?? null,
            estimatedDurationMs: q.estimatedDurationMs ?? null,
            expiresAt: q.expiresAt ?? null,
          }));
          return;
        }

        // ── Legacy Jupiter Ultra Quote fallback ──────────────────────────
        const params = new URLSearchParams({
          inputMint,
          outputMint,
          amount: String(rawAmount),
          taker: takerAddress,
          referralAccount: "5VAt8EHw6jQuSC3X2ezTZDmF9pfLrLnoZLbVwMP7B8Ga",
          referralFee: "100",
        });

        const res = await apiFetch(`/market/jup/ultra/order?${params.toString()}`, {
          method: "GET",
        });
        const data = (await res.json().catch(() => null)) as JupiterOrderResponse | null;
        if (seq !== quoteSeqRef.current) return;

        if (!res.ok || data?.error || data?.message) {
          throw new Error(
            data?.error ?? data?.message ?? data?.detail ?? `Jupiter API error ${res.status}`,
          );
        }

        const rawOutStr = data?.outAmount;
        const tx = data?.transaction;
        const reqId = data?.requestId;
        const lvbh = data?.lastValidBlockHeight != null ? String(data.lastValidBlockHeight) : null;

        if (!rawOutStr || !tx || !reqId) {
          setState((s) => ({
            ...s,
            quoteError: "Incomplete quote response. Token may not be tradeable via this route.",
            quoteLoading: false,
          }));
          return;
        }

        const outDecimals = direction === "buy" ? tokenDecimals : 6;
        const outNumber = Number(rawOutStr) / 10 ** outDecimals;

        setState((s) => ({
          ...s,
          quoteLoading: false,
          outAmount: outNumber.toLocaleString(undefined, { maximumFractionDigits: 6 }),
          outAmountRaw: String(outNumber),
          unsignedTx: tx,
          requestId: reqId,
          routeName: "jupiter-legacy",
          lastValidBlockHeight: lvbh,
        }));
      } catch (err: unknown) {
        if (seq !== quoteSeqRef.current) return;
        console.error(`[InvestStockDetails] ${direction} quote error`, err);
        const isCompliance =
          err instanceof SunriseClientError &&
          (err.status === 403 || COMPLIANCE_BLOCK_CODES.has(err.code ?? ""));

        setState((s) => ({
          ...s,
          quoteLoading: false,
          complianceBlocked: isCompliance,
          quoteError: isCompliance
            ? mapComplianceMessage(err.code, err.message)
            : getErrorMessage(err) || "Failed to get quote",
        }));
      }
    },
    [token, isSunriseToken, direction, user?.id, resolveTaker],
  );

  // ── Handle input change (validates + debounces quote fetch) ───────────────
  const handleInputChange = useCallback(
    (value: string) => {
      setInput(value);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      quoteSeqRef.current += 1;
      const seq = quoteSeqRef.current;

      setState(INITIAL_STATE);

      const parsed = Number(value);
      if (!token || !value || Number.isNaN(parsed) || parsed <= 0) return;

      if (direction === "buy") {
        if (parsed < 5) {
          setState((s) => ({
            ...s,
            quoteError: "Minimum investment is $5. Please enter an amount of at least $5.",
          }));
          return;
        }
        if (usdcBalanceRaw !== null && parsed > usdcBalanceRaw) {
          setState((s) => ({
            ...s,
            quoteError: `Insufficient USDC balance. You have ${usdcBalanceRaw.toLocaleString(undefined, { maximumFractionDigits: 2 })} USDC available.`,
          }));
          return;
        }
      } else {
        if (userShares == null || Number(userShares) <= 0) {
          setState((s) => ({
            ...s,
            quoteError: "You do not hold any shares of this stock to sell.",
          }));
          return;
        }
        if (parsed > Number(userShares)) {
          setState((s) => ({
            ...s,
            quoteError: `Insufficient shares. You only have ${Number(userShares).toLocaleString(undefined, { maximumFractionDigits: 6 })} ${token.symbol}.`,
          }));
          return;
        }
      }

      setState((s) => ({ ...s, quoteLoading: true }));
      debounceRef.current = setTimeout(() => {
        void fetchQuoteForValue(value, seq);
      }, 350);
    },
    [token, direction, usdcBalanceRaw, userShares, fetchQuoteForValue],
  );

  const refreshQuote = useCallback(() => {
    if (!input) return;
    handleInputChange(input);
  }, [input, handleInputChange]);

  const openDialogWithAmount = useCallback(
    (presetInput: string) => {
      setOpen(true);
      if (presetInput) {
        handleInputChange(presetInput);
      } else {
        setInput("");
        resetQuoteState();
      }
    },
    [handleInputChange, resetQuoteState],
  );

  // ── Log completed trade to backend + update optimistic shares ─────────────
  const recordCompletedTrade = useCallback(
    async (opts: {
      signature: string | null;
      deliveredSharesOrUsdc: string;
      sourcePrefix: "sunrise_rfq" | "invest";
    }) => {
      const privyUserId = user?.id;
      const formattedOut = Number(opts.deliveredSharesOrUsdc).toLocaleString("en-US", {
        useGrouping: false,
        maximumFractionDigits: 6,
      });

      if (privyUserId && token) {
        const ownerAddress = await resolveTaker();
        const source =
          direction === "buy" ? `${opts.sourcePrefix}_buy` : `${opts.sourcePrefix}_sell`;

        void apiFetch("/transactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            privyUserId,
            chainType: "solana",
            assetSymbol: direction === "buy" ? (token.symbol ?? "USDC") : "USDC",
            amount: formattedOut,
            direction: "incoming",
            txSignature: opts.signature,
            fromAddress: opts.sourcePrefix === "sunrise_rfq" ? "sunrise" : "jupiter",
            toAddress: ownerAddress ?? null,
            source,
          }),
        }).catch((err) => {
          console.error("[useTradeDialog] Failed to record transaction:", err);
        });

        const endpoint = direction === "buy" ? "/stock-purchases" : "/stock-sales";
        void apiFetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            privyUserId,
            stockMint: token.address,
            stockSymbol: token.symbol,
            stockName: token.name,
            usdcAmount: direction === "buy" ? input : formattedOut,
            sharesAmount: direction === "buy" ? formattedOut : input,
            walletAddress: ownerAddress ?? null,
            txSignature: opts.signature,
            jupiterRequestId: state.requestId,
            source,
          }),
        }).catch((err) => {
          console.error(`[useTradeDialog] Failed to record ${endpoint}:`, err);
        });
      }

      if (direction === "buy") {
        const added = parseFloat(opts.deliveredSharesOrUsdc);
        if (!Number.isNaN(added) && added > 0) {
          setUserShares((prev) => {
            const current = prev ? parseFloat(prev) : 0;
            return String(Math.max(current + added, 0));
          });
        }
      } else if (input) {
        const sold = parseFloat(input);
        if (!Number.isNaN(sold) && sold > 0) {
          setUserShares((prev) => {
            const current = prev ? parseFloat(prev) : 0;
            return String(Math.max(current - sold, 0));
          });
        }
      }

      void invalidatePortfolioBalances();
    },
    [
      user?.id,
      token,
      direction,
      input,
      state.requestId,
      resolveTaker,
      setUserShares,
      invalidatePortfolioBalances,
    ],
  );

  // ── Execute trade ─────────────────────────────────────────────────────────
  const handleExecute = useCallback(async () => {
    if (!state.unsignedTx || !state.requestId || !token) return;
    if (state.executeLoading || executeLoadingRef.current) return;

    executeLoadingRef.current = true;
    const attemptId = ++activeAttemptIdRef.current;
    const isAttemptCancelled = () =>
      !isMountedRef.current || activeAttemptIdRef.current !== attemptId;

    try {
      const solWallet = resolveSolanaWallet();
      const takerAddress = await resolveTaker();
      if (isAttemptCancelled()) return;

      if (!solWallet || !takerAddress) {
        setState((s) => ({
          ...s,
          executeError: "No Solana wallet available to sign transaction",
        }));
        return;
      }

      if (!signTransaction) {
        setState((s) => ({
          ...s,
          executeError: "Sign transaction functionality is not available",
        }));
        return;
      }

      setState((s) => ({
        ...s,
        executeLoading: true,
        executionStage: "signing",
        executionStatusMessage: "Waiting for wallet signature...",
        executeError: null,
        executeSuccess: null,
        quoteNeedsRefresh: false,
        openTxHash: null,
        finalTxHash: null,
      }));

      // ── Sunrise Execution Path ──────────────────────────────────────────
      if (isSunriseToken && state.routeName) {
        // CRITICAL: Sunrise rfq-fill returns a Solana v1 transaction.
        // Sign exact wire bytes without rebuilding via VersionedTransaction.deserialize!
        const rawTxBytes = base64ToUint8Array(state.unsignedTx);
        const signResult = await signTransaction({
          transaction: rawTxBytes,
          wallet: solWallet,
        });
        if (isAttemptCancelled()) return;

        const signedBytes = signResult.signedTransaction;
        const signedBase64 = uint8ArrayToBase64(signedBytes);

        setState((s) => ({
          ...s,
          executionStage: "submitted",
          executionStatusMessage: "Submitting signed order to Sunrise...",
        }));

        const execPayload = {
          quoteId: state.requestId,
          routeName: state.routeName,
          providerRequestId: state.providerRequestId ?? undefined,
          signedTransaction: signedBase64,
        };

        let capturedOpenTx: string | null = null;
        let finalOrder: {
          status: SunriseOrderStatus;
          details?: {
            openTxHash?: string;
            fillTxHash?: string;
            cancelTxHash?: string;
            refundTxHash?: string;
            deliveredAmountRaw?: string;
          };
        } | null = null;
        let nonRfqDoneTx: string | null = null;

        // Idempotent execute polling loop (up to ~3 min)
        for (let attempt = 0; attempt < 90; attempt += 1) {
          if (isAttemptCancelled()) return;

          let resp: Awaited<ReturnType<typeof executeSunriseOrder>> | null = null;
          try {
            resp = await executeSunriseOrder(execPayload);
          } catch {
            resp = null;
          }
          if (isAttemptCancelled()) return;

          // Network error, 5xx, or 429: retry SAME signed transaction safely
          if (!resp || resp.httpStatus >= 500 || resp.httpStatus === 429) {
            if (resp?.error?.code === "bad_gateway" && attempt >= 4) {
              throw new Error(resp.error.message || "Sunrise gateway error. Please try again.");
            }
            const waitMs =
              resp?.retryAfterSeconds && resp.retryAfterSeconds > 0
                ? resp.retryAfterSeconds * 1000
                : 2000;
            await new Promise((r) => setTimeout(r, waitMs));
            if (isAttemptCancelled()) return;
            continue;
          }

          // 403 compliance errors (geo_blocked, address_blocked, trading_halted)
          if (resp.httpStatus === 403 || COMPLIANCE_BLOCK_CODES.has(resp.error?.code ?? "")) {
            setState((s) => ({
              ...s,
              complianceBlocked: true,
              quoteNeedsRefresh: false,
              executionStage: "failed",
              executeError: mapComplianceMessage(resp.error?.code, resp.error?.message),
            }));
            return;
          }

          // 409: quote expired, price moved, or market closed -> prompt fresh quote
          if (resp.httpStatus === 409) {
            setState((s) => ({
              ...s,
              quoteNeedsRefresh: true,
              unsignedTx: null,
              executionStage: "failed",
              executeError:
                resp.error?.message ||
                "This quote expired before landing. Please refresh for a new quote.",
            }));
            return;
          }

          // 422: order cannot go through as signed (simulation_failed, transaction_expired,
          // transaction_failed, insufficient_sol, insufficient_balance)
          if (resp.httpStatus === 422) {
            const errCode = resp.error?.code;
            const failedTx = resp.error?.details?.txHash ?? capturedOpenTx;
            const canRequote =
              errCode === "simulation_failed" ||
              errCode === "transaction_expired" ||
              errCode === "transaction_failed" ||
              !errCode;

            let message = resp.error?.message || "Order could not be completed. Please try a new quote.";
            if (errCode === "insufficient_sol") {
              message =
                resp.error?.message ||
                "Your wallet needs a small amount of SOL to cover transaction fees. Add SOL and request a new quote.";
            } else if (errCode === "insufficient_balance") {
              message =
                resp.error?.message ||
                "Insufficient token balance for this order. Lower the amount or add funds and try again.";
            }

            setState((s) => ({
              ...s,
              quoteNeedsRefresh: canRequote,
              unsignedTx: null,
              finalTxHash: failedTx ?? s.finalTxHash,
              executionStage: "failed",
              executeError: message,
            }));
            return;
          }

          // 410 execution_expired -> fall back to GET /sunrise/orders/:txHash if we have openTxHash
          if (resp.httpStatus === 410 && capturedOpenTx) {
            const ordLookup = await fetchSunriseOrderByTx(capturedOpenTx).catch(() => null);
            if (isAttemptCancelled()) return;
            const found = ordLookup?.orders?.[0];
            if (found) {
              finalOrder = found;
              break;
            }
          }

          if (!resp.success || !resp.data) {
            throw new Error(resp.error?.message || `Order execution failed (${resp.httpStatus})`);
          }

          const data = resp.data;
          const order = data.orders?.[0];
          const txFromOrder = order?.details?.openTxHash ?? data.txHash ?? null;
          if (txFromOrder && !capturedOpenTx) {
            capturedOpenTx = txFromOrder;
            setState((s) => ({ ...s, openTxHash: txFromOrder }));
          }

          if (data.status === "CONFIRMED" && !data.done) {
            setState((s) => ({
              ...s,
              executionStage: "open",
              executionStatusMessage:
                direction === "buy"
                  ? "Order confirmed on-chain — waiting for solver to fill shares..."
                  : "Order confirmed on-chain — finalizing USDC payout...",
            }));
          }

          if (data.done) {
            if (order) {
              finalOrder = order;
            } else {
              // Non-RFQ Sunrise route (completed in single tx)
              nonRfqDoneTx = data.txHash ?? capturedOpenTx;
            }
            break;
          }

          await new Promise((r) => setTimeout(r, 2000));
          if (isAttemptCancelled()) return;
        }

        if (isAttemptCancelled()) return;

        // Evaluate final outcome
        if (finalOrder) {
          const status = finalOrder.status;
          const outDecimals =
            direction === "buy"
              ? typeof token.decimals === "number" && !Number.isNaN(token.decimals)
                ? token.decimals
                : 6
              : 6;

          const deliveredRaw = finalOrder.details?.deliveredAmountRaw;
          const deliveredUi = deliveredRaw
            ? String(Number(deliveredRaw) / 10 ** outDecimals)
            : state.outAmountRaw ?? "0";

          if (status === "FILLED" || status === "PARTIALLY_FILLED") {
            const fillTx = finalOrder.details?.fillTxHash ?? capturedOpenTx;
            setState((s) => ({
              ...s,
              executionStage: status === "FILLED" ? "filled" : "partially_filled",
              finalTxHash: fillTx,
              executionStatusMessage:
                status === "FILLED"
                  ? "Order filled on-chain"
                  : "Order partially filled — unused input refunded to your wallet",
              executeSuccess:
                status === "FILLED"
                  ? direction === "buy"
                    ? `Purchased ${Number(deliveredUi).toLocaleString(undefined, { maximumFractionDigits: 6 })} ${token.symbol}`
                    : `Sold ${input} ${token.symbol} for ${Number(deliveredUi).toLocaleString(undefined, { maximumFractionDigits: 2 })} USDC`
                  : "Partially filled — remaining balance returned to your wallet.",
            }));

            toast.success(
              direction === "buy"
                ? `Bought ${token.symbol} via Sunrise!`
                : `Sold ${token.symbol} via Sunrise!`,
            );

            await recordCompletedTrade({
              signature: fillTx,
              deliveredSharesOrUsdc: deliveredUi,
              sourcePrefix: "sunrise_rfq",
            });
            return;
          }

          // CANCELLED / REFUNDED / FAILED -> no trade happened, funds in user's wallet
          const refundTx =
            finalOrder.details?.cancelTxHash ??
            finalOrder.details?.refundTxHash ??
            capturedOpenTx;
          setState((s) => ({
            ...s,
            executionStage:
              status === "CANCELLED"
                ? "cancelled"
                : status === "REFUNDED"
                ? "refunded"
                : "failed",
            finalTxHash: refundTx,
            executeError: `Order ${status.toLowerCase()}. No trade occurred — your funds remain safely in your wallet.`,
          }));
          return;
        }

        if (nonRfqDoneTx) {
          setState((s) => ({
            ...s,
            executionStage: "filled",
            finalTxHash: nonRfqDoneTx,
            executeSuccess:
              direction === "buy"
                ? "Order completed successfully"
                : "Sell order completed successfully",
          }));
          toast.success(
            direction === "buy" ? "Trade executed successfully" : "Stock sold successfully",
          );
          await recordCompletedTrade({
            signature: nonRfqDoneTx,
            deliveredSharesOrUsdc: state.outAmountRaw ?? "0",
            sourcePrefix: "sunrise_rfq",
          });
          return;
        }

        // Still open after polling window
        setState((s) => ({
          ...s,
          executionStage: "open",
          executeError:
            "Order is still open on-chain and waiting for a fill. Check the Orders tab shortly for final status.",
        }));
        return;
      }

      // ── Legacy Jupiter Execution Path ────────────────────────────────────
      const { VersionedTransaction } = await import("@solana/web3.js");
      const txBytes = base64ToUint8Array(state.unsignedTx);
      const transaction = VersionedTransaction.deserialize(txBytes);
      const serializedTx = transaction.serialize();

      const signResult = await signTransaction({
        transaction: new Uint8Array(serializedTx),
        wallet: solWallet,
      });
      if (isAttemptCancelled()) return;

      const signedBytes = signResult.signedTransaction;
      const signedBase64 = uint8ArrayToBase64(signedBytes);

      const res = await apiFetch("/market/jup/ultra/execute", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          signedTransaction: signedBase64,
          requestId: state.requestId,
          lastValidBlockHeight: state.lastValidBlockHeight ?? undefined,
        }),
      });
      if (isAttemptCancelled()) return;

      if (!res.ok) {
        throw new Error(`Failed to execute ${direction} order: ${res.status}`);
      }
      const execData = (await res.json().catch(() => null)) as JupiterExecuteResponse | null;
      if (isAttemptCancelled()) return;
      const signature = execData?.signature ?? execData?.txid ?? null;

      setState((s) => ({
        ...s,
        executionStage: "filled",
        finalTxHash: signature,
        executeSuccess:
          direction === "buy"
            ? "Order submitted successfully"
            : "Sell order submitted successfully",
      }));
      toast.success(direction === "buy" ? "Trade executed successfully" : "Stock sold successfully");

      await recordCompletedTrade({
        signature,
        deliveredSharesOrUsdc: state.outAmountRaw ?? "0",
        sourcePrefix: "invest",
      });
    } catch (err: unknown) {
      if (isAttemptCancelled()) return;
      console.error(`[InvestStockDetails] ${direction} execute error`, err);
      const msg = getErrorMessage(err);
      const isCancelled = /reject|cancel|denied|refused|connect to wallet/i.test(msg);
      setState((s) => ({
        ...s,
        executionStage: "failed",
        executeError: isCancelled
          ? "Cancelled transaction."
          : msg || `Failed to execute ${direction} order`,
      }));
    } finally {
      if (activeAttemptIdRef.current === attemptId) {
        executeLoadingRef.current = false;
      }
      if (isMountedRef.current && activeAttemptIdRef.current === attemptId) {
        setState((s) => ({ ...s, executeLoading: false }));
      }
    }
  }, [
    state.unsignedTx,
    state.requestId,
    state.routeName,
    state.providerRequestId,
    state.lastValidBlockHeight,
    state.outAmountRaw,
    state.executeLoading,
    token,
    isSunriseToken,
    direction,
    signTransaction,
    input,
    resolveSolanaWallet,
    resolveTaker,
    recordCompletedTrade,
  ]);

  return {
    open,
    setOpen: handleSetOpen,
    input,
    setInput: handleInputChange,
    ...state,
    quoteExpiresInSec,
    openDialog,
    openDialogWithAmount,
    refreshQuote,
    handleExecute,
  };
}
