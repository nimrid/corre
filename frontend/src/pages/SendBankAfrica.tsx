import { AppShell } from "@/components/layout/AppShell";
import { ArrowLeft, Landmark, Loader2, CheckCircle2, AlertCircle, Check, ChevronsUpDown, Send, ShieldAlert, ExternalLink } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useState, useEffect, useId, useMemo, useCallback, useRef } from "react";
import type { Bank, GetBankAccounts, OfframpOrder, ResolveBankAccount } from 'paj_ramp';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { usePajSession } from "@/hooks/usePajSession";
import { PajSessionModal } from "@/components/PajSessionModal";
import { PajKycModal, isPajKycError } from "@/components/PajKycModal";
import { usePrivy, useWallets as useEvmWallets, getEmbeddedConnectedWallet } from "@privy-io/react-auth";
import { calculatePlatformFee, MARKUP_PERCENT, MIN_PLATFORM_FEE_USDC } from "@/utils/feeCalculator";
import { useWallets as useSolanaWallets } from "@privy-io/react-auth/solana";
import type { TransactionInstruction } from "@solana/web3.js";
import { apiFetch } from "@/services/apiClient";
import { toast } from "sonner";
import { getErrorMessage } from "@/services/solanaSponsorship";
import { arc, ARC_USDC_MINT, getArcPublicClient } from "@/config/arcChain";
import { parseEther, formatEther, parseUnits } from "viem";
import { useInvalidateTransactionHistory } from "@/hooks/useTransactionHistory";
import { useInvalidatePortfolioBalances } from "@/hooks/usePortfolioBalances";
import { computeSafeSendMax, parseRampQueryParams } from "@/utils/moneyMovementHelpers";

// USDC mint on Solana
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

interface SolanaWalletMeta {
  walletClientType?: string;
  chainType?: string;
}

function isSolanaWalletMeta(wallet: SolanaWalletMeta): boolean {
  return wallet.walletClientType === "solana" || wallet.chainType === "solana";
}

const SendBankAfrica = () => {
  const location = useLocation();
  const amountInputId = useId();
  const { user } = usePrivy();
  const { wallets: solanaWallets } = useSolanaWallets();
  const { wallets: evmWallets } = useEvmWallets();
  const invalidateTxHistory = useInvalidateTransactionHistory();
  const invalidatePortfolioBalances = useInvalidatePortfolioBalances();

  // PAJ Session Management
  const {
    sessionToken,
    userEmail,
    isModalOpen,
    requestSession,
    handleSessionSuccess,
    handleModalClose,
    invalidateSession,
  } = usePajSession();
  const [isKycModalOpen, setIsKycModalOpen] = useState(false);
  const [kycPajToken, setKycPajToken] = useState<string | null>(null);
  const [reauthModalOpen, setReauthModalOpen] = useState(false);

  const initialQuery = useMemo(
    () => parseRampQueryParams(location.search || window.location.search || ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [network, setNetwork] = useState<"solana" | "arc">(initialQuery.network ?? "solana");
  const [amountUSDC, setAmountUSDC] = useState(initialQuery.amount ?? "");
  const [formError, setFormError] = useState<string | null>(null);
  const [baseRate, setBaseRate] = useState<number | null>(null);
  const [rateLoading, setRateLoading] = useState(true);
  const [estimatedNaira, setEstimatedNaira] = useState<string>("");
  const [estimating, setEstimating] = useState(false);
  const [walletUsdcBalance, setWalletUsdcBalance] = useState<number | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);

  const selectedEvmWallet = getEmbeddedConnectedWallet(evmWallets) || evmWallets[0];
  const selectedSolanaWallet =
    solanaWallets.find((w) => isSolanaWalletMeta(w as SolanaWalletMeta)) ||
    solanaWallets[0];
  const evmAddress = selectedEvmWallet?.address ?? null;
  const solanaAddress = selectedSolanaWallet?.address ?? null;

  // Support URL query preselection (e.g. ?network=arc&amount=50)
  useEffect(() => {
    const parsed = parseRampQueryParams(location.search || window.location.search || "");
    if (parsed.network) {
      setNetwork(parsed.network);
    }
    if (parsed.amount) {
      setAmountUSDC(parsed.amount);
    }
  }, [location.search]);

  // Bank selection dialog state
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [openBankSelect, setOpenBankSelect] = useState(false);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [banksLoading, setBanksLoading] = useState(false);
  const [savedBankAccounts, setSavedBankAccounts] = useState<GetBankAccounts[]>([]);
  const [fetchingSaved, setFetchingSaved] = useState(false);

  // Bank form state (add new)
  const [selectedBankId, setSelectedBankId] = useState<string>("");
  const [accountNumber, setAccountNumber] = useState("");

  // Resolve state
  const [resolvingAccount, setResolvingAccount] = useState(false);
  const [resolvedAccountName, setResolvedAccountName] = useState("");
  const [resolvedBankId, setResolvedBankId] = useState(""); // bank.id from resolveBankAccount
  const [resolveError, setResolveError] = useState("");
  const [addingAccount, setAddingAccount] = useState(false);

  // Confirmation dialog state
  const [confirmAccount, setConfirmAccount] = useState<GetBankAccounts | null>(null);
  // The bank institution's MongoDB ID (from getBanks), required by createOfframpOrder
  const [confirmBankId, setConfirmBankId] = useState<string>("");
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [creatingOrder, setCreatingOrder] = useState(false);
  const creatingOrderRef = useRef(false);
  const [orderError, setOrderError] = useState("");
  const [orderSuccess, setOrderSuccess] = useState(false);
  const [createdOrderId, setCreatedOrderId] = useState("");
  const [createdOrder, setCreatedOrder] = useState<{
    accountNumber: string;
    currency: string;
    amount: number;
    fiatAmount: number;
    rate: number;
    fee: number;
    platformFee: number;
    network: "solana" | "arc";
    txHash?: string;
  } | null>(null);

  const balanceRequestIdRef = useRef(0);

  const fetchWalletUsdcBalance = useCallback(async (forceRefresh = false) => {
    const requestId = ++balanceRequestIdRef.current;
    setBalanceLoading(true);
    if (!forceRefresh) {
      setWalletUsdcBalance(null);
    }

    if (network === "arc") {
      if (!evmAddress) {
        if (requestId === balanceRequestIdRef.current) {
          setWalletUsdcBalance(null);
          setBalanceLoading(false);
        }
        return;
      }

      try {
        const client = getArcPublicClient();
        const raw = await client.getBalance({
          address: evmAddress as `0x${string}`,
        });
        if (requestId === balanceRequestIdRef.current) {
          setWalletUsdcBalance(Number(formatEther(raw)));
        }
      } catch (err) {
        console.error("[Offramp] Failed to fetch Arc USDC balance:", err);
        if (requestId === balanceRequestIdRef.current) {
          setWalletUsdcBalance(null);
        }
      } finally {
        if (requestId === balanceRequestIdRef.current) {
          setBalanceLoading(false);
        }
      }
      return;
    }

    if (!solanaAddress) {
      if (requestId === balanceRequestIdRef.current) {
        setWalletUsdcBalance(null);
        setBalanceLoading(false);
      }
      return;
    }

    try {
      const { fetchSolanaUsdcBalance } = await import("@/services/solanaRpc");
      const totalBalance = await fetchSolanaUsdcBalance(solanaAddress, forceRefresh);
      if (requestId === balanceRequestIdRef.current) {
        setWalletUsdcBalance(totalBalance);
      }
    } catch (err) {
      console.error("[Offramp] Failed to fetch Solana wallet USDC balance:", err);
      if (requestId === balanceRequestIdRef.current) {
        setWalletUsdcBalance(null);
      }
    } finally {
      if (requestId === balanceRequestIdRef.current) {
        setBalanceLoading(false);
      }
    }
  }, [network, solanaAddress, evmAddress]);

  useEffect(() => {
    void fetchWalletUsdcBalance(false);
    return () => {
      balanceRequestIdRef.current += 1;
    };
  }, [fetchWalletUsdcBalance]);

  useEffect(() => {
    const fetchBaseRate = async () => {
      try {
        const res = await apiFetch("/paj-ramp/rate/offRamp");
        if (res.ok) {
          const rateData = await res.json();
          if (rateData && rateData.rate) {
            setBaseRate(rateData.rate);
          }
        }
      } catch (err) {
        console.error("Failed to fetch base offramp rate:", err);
      } finally {
        setRateLoading(false);
      }
    };
    fetchBaseRate();
  }, []);

  useEffect(() => {
    const numAmount = Number(amountUSDC);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setEstimatedNaira("");
      return;
    }
    setEstimating(true);
    if (baseRate) {
      const fee = calculatePlatformFee(numAmount);
      const netUSDC = Math.max(0, numAmount - fee);
      setEstimatedNaira((netUSDC * baseRate).toFixed(2));
    }
    setEstimating(false);
  }, [amountUSDC, baseRate]);

  const rawNumUSDC = Number(amountUSDC);
  const numUSDC = Number.isFinite(rawNumUSDC) ? rawNumUSDC : 0;
  const currentFee = calculatePlatformFee(numUSDC);
  const isExceedingBalance = walletUsdcBalance !== null && numUSDC > walletUsdcBalance;
  const isBelowMinimum = numUSDC > 0 && numUSDC <= currentFee;
  const maxUsdcAmount = computeSafeSendMax(
    walletUsdcBalance,
    network === "arc"
      ? { gasReserve: 0.001, maxDecimals: 4 }
      : { gasReserve: 0, maxDecimals: 6 },
  );

  const handleOpenDialog = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!amountUSDC || !Number.isFinite(rawNumUSDC) || rawNumUSDC <= 0) {
      setFormError("Please enter a valid USDC amount.");
      return;
    }

    if (isExceedingBalance || isBelowMinimum) {
      return;
    }

    if (network === "arc") {
      if (!evmAddress) {
        setFormError("No Arc EVM wallet found. Please make sure you are logged in.");
        return;
      }
    } else {
      if (!solanaAddress) {
        setFormError("No Solana wallet found. Please make sure your wallet is connected.");
        return;
      }
    }
    
    // Request session token first if needed
    let token = sessionToken;
    if (!token) {
      try {
        token = await requestSession();
      } catch (err: unknown) {
        console.error("Session setup required:", err);
        return;
      }
    }
    
    setIsDialogOpen(true);

    setFetchingSaved(true);
    let sessionExpiredOnLoad = false;
    try {
      const accountsRes = await apiFetch("/paj-ramp/bank-accounts", {
        headers: { "x-paj-token": token },
      });
      if (accountsRes.status === 401) {
        sessionExpiredOnLoad = true;
        invalidateSession();
        setIsDialogOpen(false);
        setReauthModalOpen(true);
        setFormError("Your PAJ Ramp session expired. Please re-verify your email to continue.");
        return;
      }
      if (!accountsRes.ok) {
        throw new Error("Failed to fetch saved accounts");
      }
      const fetchedAccounts = (await accountsRes.json()) as GetBankAccounts[];
      setSavedBankAccounts(Array.isArray(fetchedAccounts) ? fetchedAccounts : []);
      if (!Array.isArray(fetchedAccounts) || fetchedAccounts.length === 0) {
        setIsAddingNew(true);
      }
    } catch (err) {
      console.error("Error fetching saved accounts:", err);
      setIsAddingNew(true);
    } finally {
      setFetchingSaved(false);
    }

    if (sessionExpiredOnLoad) {
      return;
    }

    if (banks.length === 0) {
      setBanksLoading(true);
      try {
        const banksRes = await apiFetch("/paj-ramp/banks", {
          headers: { "x-paj-token": token },
        });
        if (banksRes.status === 401) {
          invalidateSession();
          setIsDialogOpen(false);
          setReauthModalOpen(true);
          setFormError("Your PAJ Ramp session expired. Please re-verify your email to continue.");
          return;
        }
        if (banksRes.ok) {
          const fetchedBanks = (await banksRes.json()) as Bank[];
          setBanks(Array.isArray(fetchedBanks) ? fetchedBanks : []);
        }
      } catch (err) {
        console.error("Error fetching banks:", err);
      } finally {
        setBanksLoading(false);
      }
    }
  };

  useEffect(() => {
    if (accountNumber.length === 10 && selectedBankId && sessionToken) {
      setResolvingAccount(true);
      setResolvedAccountName("");
      setResolveError("");

      const resolve = async () => {
        try {
          const res = await apiFetch("/paj-ramp/resolve-account", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-paj-token": sessionToken,
            },
            body: JSON.stringify({ bankId: selectedBankId, accountNumber }),
          });
          if (res.status === 401) {
            invalidateSession();
            setIsDialogOpen(false);
            setReauthModalOpen(true);
            setResolveError("Your PAJ Ramp session expired. Please re-verify your email to continue.");
            return;
          }
          if (!res.ok) {
            const errData = await res.json().catch(() => null);
            throw new Error(errData?.error || "Failed to resolve account.");
          }
          const result = (await res.json()) as ResolveBankAccount;
          if (result && result.accountName) {
            setResolvedAccountName(result.accountName);
            setResolvedBankId(result.bank.id); // capture the institution ID
          } else {
            setResolveError("Could not resolve account name.");
          }
        } catch (err: unknown) {
          setResolveError(getErrorMessage(err) || "Failed to resolve account.");
        } finally {
          setResolvingAccount(false);
        }
      };
      resolve();
    } else {
      setResolvedAccountName("");
      setResolvedBankId("");
      setResolveError("");
    }
  }, [accountNumber, selectedBankId, sessionToken, invalidateSession]);

  const handleAddAccount = async () => {
    setAddingAccount(true);
    try {
      const res = await apiFetch("/paj-ramp/bank-accounts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(sessionToken ? { "x-paj-token": sessionToken } : {}),
        },
        body: JSON.stringify({ bankId: selectedBankId, accountNumber }),
      });
      if (res.status === 401) {
        invalidateSession();
        setIsDialogOpen(false);
        setReauthModalOpen(true);
        setResolveError("Your PAJ Ramp session expired. Please re-verify your email to continue.");
        return;
      }
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.error || "Failed to add account");
      }
      const added = await res.json();
      console.log("Successfully added bank account");

      if (added) {
        const newAccount = added as unknown as GetBankAccounts;
        setSavedBankAccounts(prev => [...prev, newAccount]);
        setIsAddingNew(false);
        setIsDialogOpen(false);
        setConfirmAccount(newAccount);
        // resolvedBankId was captured from resolveBankAccount during the resolve useEffect
        setConfirmBankId(resolvedBankId);
        setIsConfirmOpen(true);
        setOrderError("");
        setOrderSuccess(false);
      }

      setResolvedAccountName("");
      setResolvedBankId("");
      setAccountNumber("");
      setSelectedBankId("");
    } catch (err: unknown) {
      setResolveError(getErrorMessage(err) || "Failed to add account");
    } finally {
      setAddingAccount(false);
    }
  };

  // Called when the user clicks a saved account — just open confirm dialog.
  // The bank ID will be resolved inside handleConfirmOrder under the loading state.
  const handleSelectAccount = (account: GetBankAccounts) => {
    setIsDialogOpen(false);
    setConfirmAccount(account);
    setConfirmBankId("");
    setIsConfirmOpen(true);
    setOrderError("");
    setOrderSuccess(false);
  };

  // Called when user confirms the order
  const handleConfirmOrder = async () => {
    if (creatingOrder || creatingOrderRef.current) return;
    if (!confirmAccount) return;

    const activeArcWallet =
      network === "arc"
        ? getEmbeddedConnectedWallet(evmWallets) || evmWallets[0]
        : null;
    const activeSolanaWallet =
      network === "solana"
        ? solanaWallets.find((w) => isSolanaWalletMeta(w as SolanaWalletMeta)) ||
          solanaWallets[0]
        : null;

    if (network === "arc" && !activeArcWallet?.address) {
      setOrderError("No wallet connected for this network.");
      return;
    }
    if (network === "solana" && !activeSolanaWallet?.address) {
      setOrderError("No wallet connected for this network.");
      return;
    }

    creatingOrderRef.current = true;
    setCreatingOrder(true);
    setOrderError("");
    try {
      // Get/ensure session token
      let token = sessionToken;
      if (!token) {
        try {
          token = await requestSession();
        } catch (err: unknown) {
          setOrderError(
            getErrorMessage(err) || "Session setup required. Please try again.",
          );
          setCreatingOrder(false);
          return;
        }
      }

      // Resolve the bank institution ID via resolve-account.
      // We match the saved account's bank name against the banks list to get the bankId.
      let bankInstId = confirmBankId; // already set for newly-added accounts
      if (!bankInstId) {
        console.log("[Offramp] Resolving bank ID for:", confirmAccount.bank);
        const matchedBank = banks.find(
          (b) => b.name.toLowerCase() === confirmAccount.bank.toLowerCase()
        );
        if (!matchedBank) {
          setOrderError(`Could not identify bank "${confirmAccount.bank}". Please go back and re-add this account.`);
          setCreatingOrder(false);
          return;
        }
        const resolveRes = await apiFetch("/paj-ramp/resolve-account", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-paj-token": token,
          },
          body: JSON.stringify({
            bankId: matchedBank.id,
            accountNumber: confirmAccount.accountNumber,
          }),
        });
        if (resolveRes.status === 401) {
          invalidateSession();
          setReauthModalOpen(true);
          setOrderError("Your PAJ Ramp session expired. Please re-verify your email to continue.");
          return;
        }
        if (!resolveRes.ok) {
          setOrderError("Could not verify bank account. Please try again.");
          setCreatingOrder(false);
          return;
        }
        const resolved = (await resolveRes.json()) as ResolveBankAccount;
        if (!resolved?.bank?.id) {
          setOrderError("Could not verify bank account. Please try again.");
          setCreatingOrder(false);
          return;
        }
        bankInstId = resolved.bank.id;
      }

      const orderChain = network === "arc" ? "ARC" : "SOLANA";
      const orderMint = network === "arc" ? ARC_USDC_MINT : USDC_MINT;

      console.log("[Offramp] Creating offramp order...");

      const orderRes = await apiFetch("/paj-ramp/offramp-order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-paj-token": token,
        },
        body: JSON.stringify({
          amount: Number(amountUSDC),
          bank: bankInstId,
          accountNumber: confirmAccount.accountNumber,
          mint: orderMint,
          chain: orderChain,
        }),
      });

      if (orderRes.status === 401) {
        invalidateSession();
        setReauthModalOpen(true);
        setOrderError("Your PAJ Ramp session expired. Please re-verify your email to continue.");
        return;
      }

      if (!orderRes.ok) {
        const errData = await orderRes.json().catch(() => null);
        const errMsg =
          errData?.error || errData?.message || "Failed to create order. Please try again.";
        if (isPajKycError(errData, errMsg)) {
          setKycPajToken(token);
          setIsKycModalOpen(true);
          setOrderError("One-time BVN or NIN verification is required by PAJ Ramp before sending to a Nigerian bank.");
          return;
        }
        throw new Error(errMsg);
      }

      const order = (await orderRes.json()) as OfframpOrder & { serverFeeUsdc?: number };
      const dynamicFee =
        typeof order?.serverFeeUsdc === "number"
          ? order.serverFeeUsdc
          : typeof order?.fee === "number"
            ? order.fee
            : calculatePlatformFee(Number(amountUSDC));
      console.log("[Offramp] Order created successfully");
      setCreatedOrderId(order?.id || "");

      // ── On-chain transfer of USDC to PAJ deposit address ──
      try {
        if (network === "arc") {
          const arcWallet = activeArcWallet!;
          console.log("[Offramp] Sending Arc USDC from wallet:", arcWallet.address, "to deposit address:", order.address);

          // Switch to Arc network if needed and verify active chainId before signing
          if (arcWallet.chainId !== `eip155:${arc.id}`) {
            try {
              await arcWallet.switchChain(arc.id);
            } catch (switchErr: unknown) {
              console.warn("[Offramp] Failed switching to Arc:", switchErr);
              setOrderError("Please switch your wallet to the Arc network before sending.");
              return;
            }
          }

          const provider = await arcWallet.getEthereumProvider();
          const currentChainId = Number(
            await provider.request({ method: "eth_chainId" })
          );
          if (currentChainId !== arc.id) {
            setOrderError("Please switch your wallet to the Arc network before sending.");
            return;
          }

          const rawWei = parseEther(amountUSDC.trim());

          const txHash = (await provider.request({
            method: "eth_sendTransaction",
            params: [
              {
                from: arcWallet.address,
                to: order.address,
                value: `0x${rawWei.toString(16)}`,
              },
            ],
          })) as string;

          console.log("[Offramp] Arc USDC transaction broadcast! Hash:", txHash);

          // Wait for confirmation via dedicated Arc RPC
          try {
            const publicClient = getArcPublicClient();
            await publicClient.waitForTransactionReceipt({
              hash: txHash as `0x${string}`,
            });
            console.log("[Offramp] Arc transaction confirmed on-chain!");
          } catch (receiptErr) {
            console.warn("[Offramp] Arc waitForTransactionReceipt timed out:", receiptErr);
          }

          setCreatedOrder({
            accountNumber: confirmAccount?.accountNumber ?? "",
            currency: "NGN",
            amount: order.amount,
            fiatAmount: order.fiatAmount,
            rate: order.rate,
            fee: order.fee,
            platformFee: dynamicFee,
            network: "arc",
            txHash,
          });

          if (user?.id) {
            void apiFetch("/transactions", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                privyUserId: user.id,
                chainType: "arc",
                assetSymbol: "USDC",
                amount: order.amount.toString(),
                direction: "outgoing",
                txSignature: txHash || null,
                fromAddress: arcWallet.address,
                toAddress: order.address,
                source: "offramp",
              }),
            }).finally(() => {
              void invalidateTxHistory();
              void invalidatePortfolioBalances();
              void fetchWalletUsdcBalance(true);
            });
          } else {
            void invalidateTxHistory();
            void invalidatePortfolioBalances();
            void fetchWalletUsdcBalance(true);
          }
        } else {
          // Solana SPL USDC transfer
          const selectedWallet = activeSolanaWallet!;
          console.log("[Offramp] Sending USDC transaction from wallet:", selectedWallet.address);
          
          const { PublicKey, Transaction, VersionedTransaction, TransactionMessage } = await import("@solana/web3.js");
          const { getAssociatedTokenAddress, createTransferInstruction, createAssociatedTokenAccountInstruction } = await import("@solana/spl-token");

          const { getSolanaConnection } = await import("@/services/solanaRpc");
          const connection = getSolanaConnection("mainnet-beta");

          const fromPubkey = new PublicKey(selectedWallet.address);
          const toPubkey = new PublicKey(order.address);

          const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");

          // IMPORTANT: Use user-specified amountUSDC
          const amountNumber = Number(amountUSDC);
          const usdcMint = new PublicKey(USDC_MINT);
          
          const fromTokenAccount = await getAssociatedTokenAddress(usdcMint, fromPubkey);
          const toTokenAccount = await getAssociatedTokenAddress(usdcMint, toPubkey);

          // 6 decimals for USDC on Solana (exact BigInt scaling avoids float truncation like 4.1 * 1e6 -> 4099999)
          const rawAmount = parseUnits(amountUSDC.trim(), 6);

          const instructions: TransactionInstruction[] = [];

          const toAccountInfo = await connection.getAccountInfo(toTokenAccount);
          if (!toAccountInfo) {
            instructions.push(
              createAssociatedTokenAccountInstruction(fromPubkey, toTokenAccount, toPubkey, usdcMint)
            );
          }

          instructions.push(
            createTransferInstruction(fromTokenAccount, toTokenAccount, fromPubkey, rawAmount)
          );

          // Security: Strip CloseAccount instructions (discriminator 0x0a)
          const filteredInstructions = instructions.filter((ix) => {
            if (ix.data && ix.data.length > 0) {
              return ix.data[0] !== 0x0a;
            }
            return true;
          });

          // ── Gas sponsorship check ──
          let useGasSponsorship = false;
          let feePayerAddress = "";

          try {
            const eligibilityResponse = await apiFetch("/gas-sponsorship/check", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                privyUserId: user?.id,
                amountUSD: Number(amountUSDC),
              }),
            });

            if (eligibilityResponse.ok) {
              const eligibility = await eligibilityResponse.json();

              if (eligibility.allowed === false) {
                setOrderError(eligibility.reason || "Transfer limit reached.");
                return;
              }

              if (eligibility.sponsorshipAllowed !== false && eligibility.feePayerAddress) {
                useGasSponsorship = true;
                feePayerAddress = eligibility.feePayerAddress;
                console.log("[Offramp] Gas sponsorship approved, fee payer:", feePayerAddress);
              } else {
                console.log("[Offramp] Gas sponsorship not available:", eligibility.reason || "amount above limit");
              }
            } else {
              console.warn("[Offramp] Gas sponsorship check returned non-OK, falling back to user-pays");
            }
          } catch (eligibilityError) {
            console.warn("[Offramp] Gas sponsorship check failed, falling back to user-pays:", eligibilityError);
          }

          let signature = "";

          if (useGasSponsorship) {
            // Build a VersionedTransaction with the fee payer as the payer
            const message = new TransactionMessage({
              payerKey: new PublicKey(feePayerAddress),
              recentBlockhash: blockhash,
              instructions: filteredInstructions,
            }).compileToV0Message();

            const versionedTransaction = new VersionedTransaction(message);

            // User signs (does NOT broadcast)
            const signedTxResponse = await selectedWallet.signTransaction({
              transaction: versionedTransaction.serialize(),
            });

            const serializedTransaction = Buffer.from(signedTxResponse.signedTransaction).toString("base64");

            // Send to backend for fee payer co-signing + broadcast
            const sponsorRes = await apiFetch("/gas-sponsorship/sponsor-transaction", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ transaction: serializedTransaction }),
            });

            if (!sponsorRes.ok) {
              let errText = await sponsorRes.text();
              try {
                const errObj = JSON.parse(errText);
                errText = errObj.error || errText;
              } catch (_e) {
                // ignore JSON parse error
              }
              throw new Error(`Sponsorship failed: ${errText}`);
            }

            const sponsorData = await sponsorRes.json();
            signature = sponsorData.transactionHash;
            console.log("[Offramp] Sponsored transaction sent:", signature);
          } else {
            // Fallback: user pays gas fees
            const transaction = new Transaction();
            transaction.feePayer = fromPubkey;
            transaction.recentBlockhash = blockhash;

            for (const ix of filteredInstructions) {
              transaction.add(ix);
            }

            const signedTxResponse = await selectedWallet.signTransaction({
              transaction: transaction.serialize({ requireAllSignatures: false }),
            });

            signature = await connection.sendRawTransaction(signedTxResponse.signedTransaction);
          }

          // Wait for confirmation with a robust approach
          try {
            await connection.confirmTransaction(
              {
                signature,
                blockhash,
                lastValidBlockHeight,
              },
              "confirmed"
            );
          } catch (confirmError: unknown) {
            console.warn("[Offramp] Confirmation wait timed out or failed, checking status manually:", confirmError);

            const status = await connection.getSignatureStatus(signature);
            const hasSucceeded =
              status.value?.confirmationStatus === "confirmed" ||
              status.value?.confirmationStatus === "finalized";

            if (!hasSucceeded && status.value?.err) {
              throw new Error(`Transaction failed: ${JSON.stringify(status.value.err)}`);
            }

            if (!status.value) {
              console.error("[Offramp] No status found for signature after timeout");
              setOrderError(
                `Your Solana transaction timed out before confirmation could be verified. Please check Solscan (https://solscan.io/tx/${signature}) before retrying to avoid sending twice.`,
              );
              return;
            }
          }

          console.log("[Offramp] Transaction successfully completed:", signature);

          setCreatedOrder({
            accountNumber: confirmAccount?.accountNumber ?? "",
            currency: "NGN",
            amount: order.amount,
            fiatAmount: order.fiatAmount,
            rate: order.rate,
            fee: order.fee,
            platformFee: dynamicFee,
            network: "solana",
            txHash: signature,
          });

          if (user?.id) {
            void apiFetch("/transactions", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                privyUserId: user.id,
                chainType: "solana",
                assetSymbol: "USDC",
                amount: order.amount.toString(),
                direction: "outgoing",
                txSignature: signature || null,
                fromAddress: selectedWallet.address,
                toAddress: order.address,
                source: "offramp",
              }),
            }).finally(() => {
              void invalidateTxHistory();
              void invalidatePortfolioBalances();
              void fetchWalletUsdcBalance(true);
            });
          } else {
            void invalidateTxHistory();
            void invalidatePortfolioBalances();
            void fetchWalletUsdcBalance(true);
          }
        }
      } catch (txErr: unknown) {
        console.error("[Offramp] Wallet transaction failed:", txErr);
        const txMsg = getErrorMessage(txErr);
        const isCancelled = /reject|cancel|denied|refused|connect to wallet/i.test(txMsg);
        if (isCancelled) {
          setOrderError(
            order?.id
              ? `Transaction was cancelled so no USDC was sent (PAJ order ref: ${order.id}). You can retry when ready.`
              : "Cancelled transaction. No USDC was sent from your wallet."
          );
          return;
        }
        const reason = txMsg ? ` (${txMsg})` : "";
        setOrderError(
          order?.id
            ? `On-chain USDC transfer failed${reason}, so no funds were sent. Your PAJ order reference (${order.id}) was created — please retry.`
            : `On-chain USDC transfer failed${reason}, so no funds were sent. Please retry.`
        );
        return;
      }

      setOrderSuccess(true);
    } catch (err: unknown) {
      const errObj =
        typeof err === "object" && err !== null
          ? (err as { message?: unknown; response?: { data?: unknown } })
          : null;
      console.error(
        "[Offramp] createOfframpOrder failed:",
        errObj?.response?.data ?? err,
      );
      let pajMsg = "Failed to create order. Please try again.";
      if (typeof err === "string") {
        pajMsg = err;
      } else if (err instanceof Error) {
        pajMsg = err.message;
      } else if (errObj !== null) {
        const resData = errObj.response?.data;
        if (typeof resData === "string") {
          pajMsg = resData;
        } else if (typeof resData === "object" && resData !== null) {
          const dataObj = resData as { message?: unknown; error?: unknown };
          if (typeof dataObj.message === "string") {
            pajMsg = dataObj.message;
          } else if (Array.isArray(dataObj.message)) {
            pajMsg = dataObj.message.map(String).join(", ");
          } else if (typeof dataObj.error === "string") {
            pajMsg = dataObj.error;
          } else if (typeof errObj.message === "string") {
            pajMsg = errObj.message;
          }
        } else if (typeof errObj.message === "string") {
          pajMsg = errObj.message;
        }
      }
      setOrderError(pajMsg);
    } finally {
      creatingOrderRef.current = false;
      setCreatingOrder(false);
    }
  };

  return (
    <AppShell subtitle="Cash out to Naira" maxWidth="default">
      {/* PAJ Session Modal */}
      {userEmail && (
        <PajSessionModal
          isOpen={isModalOpen || reauthModalOpen}
          onClose={() => {
            setReauthModalOpen(false);
            handleModalClose();
          }}
          onSuccess={(newToken) => {
            setReauthModalOpen(false);
            setOrderError("");
            handleSessionSuccess(newToken);
          }}
          userEmail={userEmail}
        />
      )}

      <div className="space-y-6">
        <Link
          to="/send/bank"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Send to bank</span>
        </Link>

        {/* Warm Editorial Header */}
        <header className="rounded-2xl border border-border bg-brand-bg p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2">
            <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
              NAIRA OFF-RAMP
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
              Cash out to Nigerian bank
            </h1>
            <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
              Convert USDC directly to Naira and settle straight into your Nigerian bank account.
            </p>
          </div>

          <div className="shrink-0">
            {rateLoading ? (
              <Skeleton className="h-9 w-36 rounded-full" />
            ) : baseRate ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs">
                <span className="text-muted-foreground">Live rate</span>
                <span className="font-mono tabular-nums font-semibold text-foreground">
                  $1 = ₦{baseRate.toLocaleString()}
                </span>
              </div>
            ) : (
              <div className="inline-flex items-center rounded-full border border-border bg-card px-3.5 py-1.5 text-xs text-muted-foreground">
                Rate unavailable
              </div>
            )}
          </div>
        </header>

        {/* 8/4 Editorial Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Form Column */}
          <div className="lg:col-span-8">
            <div className="rounded-2xl border border-border bg-card p-6 space-y-5">
              <form onSubmit={handleOpenDialog} noValidate className="space-y-5">
                {/* Source Network Toggle */}
                <div className="space-y-2">
                  <span className="block text-xs font-medium text-foreground">Source network</span>
                  <div
                    role="group"
                    aria-label="Source network"
                    className="grid grid-cols-2 gap-1.5 rounded-full border border-border bg-muted p-1"
                  >
                    <button
                      type="button"
                      aria-pressed={network === "solana"}
                      onClick={() => {
                        setNetwork("solana");
                        setFormError(null);
                      }}
                      className={cn(
                        "rounded-full py-2 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        network === "solana"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Solana (SPL USDC)
                    </button>
                    <button
                      type="button"
                      aria-pressed={network === "arc"}
                      onClick={() => {
                        setNetwork("arc");
                        setFormError(null);
                      }}
                      className={cn(
                        "rounded-full py-2 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        network === "arc"
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Arc (Native USDC)
                    </button>
                  </div>
                </div>

                {/* Amount Input */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor={amountInputId} className="text-xs font-medium text-foreground">
                      Amount (USDC)
                    </Label>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <span>
                        Available:{" "}
                        <span className="font-mono tabular-nums font-medium text-foreground">
                          {balanceLoading ? (
                            <Loader2 className="w-3 h-3 animate-spin inline" />
                          ) : walletUsdcBalance !== null ? (
                            `${walletUsdcBalance.toLocaleString(undefined, { maximumFractionDigits: 4 })} USDC`
                          ) : (
                            "0.00 USDC"
                          )}
                        </span>
                      </span>
                      <button
                        type="button"
                        disabled={!maxUsdcAmount || balanceLoading}
                        onClick={() => {
                          if (!maxUsdcAmount) return;
                          setAmountUSDC(maxUsdcAmount);
                          setFormError(null);
                        }}
                        className="rounded-full border border-border bg-muted/60 px-2.5 py-0.5 font-mono text-[11px] font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Max
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-base text-muted-foreground"
                    >
                      $
                    </span>
                    <Input
                      id={amountInputId}
                      type="number"
                      inputMode="decimal"
                      min="0.51"
                      step="any"
                      placeholder="0.00"
                      className={cn(
                        "h-12 pl-8 pr-16 rounded-xl bg-background font-mono tabular-nums text-xl md:text-xl text-foreground",
                        isExceedingBalance || isBelowMinimum
                          ? "border-destructive focus-visible:ring-destructive"
                          : "border-border",
                      )}
                      value={amountUSDC}
                      onChange={(e) => {
                        setAmountUSDC(e.target.value);
                        setFormError(null);
                      }}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-medium text-muted-foreground"
                    >
                      USDC
                    </span>
                  </div>

                  {isExceedingBalance && (
                    <p role="alert" className="text-xs text-destructive dark:text-red-400 font-medium">
                      Amount exceeds your available balance of{" "}
                      <span className="font-mono tabular-nums">
                        {walletUsdcBalance?.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                      </span>{" "}
                      USDC.
                    </p>
                  )}

                  {isBelowMinimum && (
                    <p className="text-xs text-amber-800 dark:text-amber-300 font-medium">
                      Amount must be greater than the{" "}
                      <span className="font-mono tabular-nums">{currentFee.toFixed(2)} USDC</span> platform fee.
                    </p>
                  )}

                  {formError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive dark:text-red-400"
                    >
                      {formError}
                    </div>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full h-11 rounded-full font-semibold inline-flex items-center justify-center gap-2"
                  disabled={!amountUSDC || numUSDC <= 0 || isExceedingBalance || isBelowMinimum}
                >
                  <Send className="w-4 h-4" />
                  <span>Choose bank account</span>
                </Button>
              </form>
            </div>
          </div>

          {/* Right Sticky Payout Summary Rail */}
          <aside className="lg:col-span-4 lg:sticky lg:top-20">
            <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                PAYOUT SUMMARY
              </p>

              <dl className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Amount to send</dt>
                  <dd className="font-mono tabular-nums font-medium text-foreground">
                    {numUSDC > 0 ? `${numUSDC.toLocaleString(undefined, { maximumFractionDigits: 6 })} USDC` : "—"}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">
                    Platform fee ({(MARKUP_PERCENT * 100).toFixed(0)}%, min {MIN_PLATFORM_FEE_USDC.toFixed(2)})
                  </dt>
                  <dd className="font-mono tabular-nums font-medium text-foreground">
                    {numUSDC > 0 ? `${currentFee.toFixed(2)} USDC` : "—"}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Net USDC exchanged</dt>
                  <dd className="font-mono tabular-nums font-medium text-foreground">
                    {numUSDC > 0 ? `${Math.max(0, numUSDC - currentFee).toFixed(2)} USDC` : "—"}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Exchange rate</dt>
                  <dd className="font-mono tabular-nums font-medium text-foreground">
                    {rateLoading ? "Loading..." : baseRate ? `$1 = ₦${baseRate.toLocaleString()}` : "Unavailable"}
                  </dd>
                </div>

                <div className="h-px bg-border my-2" />

                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-sm font-medium text-foreground">Estimated payout</dt>
                  <dd className="font-mono tabular-nums text-lg font-semibold text-emerald-700 dark:text-emerald-400">
                    {estimating
                      ? "Calculating..."
                      : estimatedNaira
                        ? `~₦${Number(estimatedNaira).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : "—"}
                  </dd>
                </div>
              </dl>

              <p className="text-[11px] text-muted-foreground leading-relaxed pt-2 border-t border-border">
                Powered by PAJ Ramp · Naira payouts typically settle within minutes after transfer confirmation.
              </p>
            </div>
          </aside>
        </div>

        {/* ── Bank Selection Dialog ── */}
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent className="sm:max-w-md border-border bg-card max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="font-serif text-2xl font-normal tracking-tight text-foreground flex items-center gap-2">
                <Landmark className="w-5 h-5 text-foreground" />
                Bank details
              </DialogTitle>
              <DialogDescription>
                {isAddingNew
                  ? "Add the bank account you will receive NGN to."
                  : "Select a saved bank account or add a new one."}
              </DialogDescription>
            </DialogHeader>

            {fetchingSaved ? (
              <div className="flex justify-center items-center py-8">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
              </div>
            ) : !isAddingNew && savedBankAccounts.length > 0 ? (
              <div className="space-y-4 py-2">
                <p className="text-xs font-medium uppercase tracking-[0.1em] text-muted-foreground">
                  Saved accounts
                </p>
                <div className="space-y-2.5">
                  {savedBankAccounts.map((account) => (
                    <button
                      type="button"
                      key={account.id}
                      className="w-full text-left flex flex-col p-4 rounded-xl border border-border bg-muted/40 hover:bg-muted/70 hover:border-foreground/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => handleSelectAccount(account)}
                    >
                      <span className="font-medium text-sm text-foreground">{account.accountName}</span>
                      <div className="flex items-center justify-between mt-1 text-muted-foreground text-xs">
                        <span>{account.bank}</span>
                        <span className="font-mono tabular-nums">{account.accountNumber}</span>
                      </div>
                    </button>
                  ))}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full rounded-full"
                  onClick={() => setIsAddingNew(true)}
                >
                  + Add new bank account
                </Button>
              </div>
            ) : (
              <div className="space-y-4 py-2">
                {savedBankAccounts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsAddingNew(false)}
                    className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                  >
                    <ArrowLeft className="w-3 h-3" /> Back to saved accounts
                  </button>
                )}

                <div className="space-y-2 flex flex-col">
                  <label className="text-xs font-medium text-foreground">Select bank</label>
                  <Popover open={openBankSelect} onOpenChange={setOpenBankSelect}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        role="combobox"
                        aria-expanded={openBankSelect}
                        disabled={banksLoading}
                        className="w-full justify-between bg-background border-border text-foreground font-normal hover:bg-muted h-10 px-3 py-2 rounded-xl"
                      >
                        <span className="truncate max-w-[90%] text-left">
                          {banksLoading
                            ? "Loading banks..."
                            : selectedBankId
                              ? banks.find((bank) => (bank.id || bank.code) === selectedBankId)?.name
                              : "Search bank..."}
                        </span>
                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                      <Command>
                        <CommandInput placeholder="Search bank name..." />
                        <CommandList>
                          <CommandEmpty>No bank found.</CommandEmpty>
                          <CommandGroup>
                            {banks.map((bank) => {
                              const bankId = bank.id || bank.code;
                              return (
                                <CommandItem
                                  key={bankId}
                                  value={bank.name}
                                  onSelect={() => {
                                    setSelectedBankId(bankId === selectedBankId ? "" : bankId);
                                    setOpenBankSelect(false);
                                  }}
                                >
                                  <Check
                                    className={cn(
                                      "mr-2 h-4 w-4",
                                      selectedBankId === bankId ? "opacity-100 text-foreground" : "opacity-0"
                                    )}
                                  />
                                  {bank.name}
                                </CommandItem>
                              );
                            })}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-medium text-foreground">Account number</label>
                  <div className="relative">
                    <Input
                      type="text"
                      inputMode="numeric"
                      maxLength={10}
                      placeholder="10-digit account number"
                      className="h-10 bg-background border-border rounded-xl font-mono tabular-nums text-sm text-foreground"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))}
                      disabled={resolvingAccount || addingAccount}
                    />
                    {resolvingAccount && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2">
                        <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                      </div>
                    )}
                  </div>
                </div>

                {resolvedAccountName && (
                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 flex items-start gap-3">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="flex flex-col">
                      <span className="text-xs font-medium text-emerald-800 dark:text-emerald-300">Account verified</span>
                      <span className="text-xs text-foreground">{resolvedAccountName}</span>
                    </div>
                  </div>
                )}

                {resolveError && (
                  <div role="alert" className="rounded-xl bg-destructive/10 border border-destructive/25 p-3 flex items-start gap-3">
                    <AlertCircle className="w-4 h-4 text-destructive dark:text-red-400 shrink-0 mt-0.5" />
                    <div className="flex flex-col">
                      <span className="text-xs font-medium text-destructive dark:text-red-400">Verification failed</span>
                      <span className="text-xs text-muted-foreground">{resolveError}</span>
                    </div>
                  </div>
                )}

                <Button
                  type="button"
                  className="w-full h-10 rounded-full font-semibold"
                  disabled={!resolvedAccountName || addingAccount}
                  onClick={handleAddAccount}
                >
                  {addingAccount ? (
                    <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Saving...</>
                  ) : (
                    "Save account & continue"
                  )}
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* ── Confirmation Dialog ── */}
        <Dialog open={isConfirmOpen} onOpenChange={(open) => {
          if (!creatingOrder) {
            setIsConfirmOpen(open);
            if (!open) {
              setOrderSuccess(false);
              setOrderError("");
              setConfirmAccount(null);
            }
          }
        }}>
          <DialogContent className="sm:max-w-md border-border bg-card">
            <DialogHeader>
              <DialogTitle className="font-serif text-2xl font-normal tracking-tight text-foreground flex items-center gap-2">
                {orderSuccess ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-foreground" />
                )}
                {orderSuccess ? "Order created" : "Confirm transfer"}
              </DialogTitle>
              <DialogDescription>
                {orderSuccess
                  ? "Your off-ramp order has been placed successfully."
                  : "Review the details below before confirming."}
              </DialogDescription>
            </DialogHeader>

            {!orderSuccess ? (
              <>
                {/* Summary card */}
                <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2.5 my-1 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Amount to send</span>
                    <span className="font-mono tabular-nums font-semibold text-base text-foreground">{numUSDC} USDC</span>
                  </div>

                  <div className="flex justify-between items-center text-muted-foreground">
                    <span>Platform fee</span>
                    <span className="font-mono tabular-nums font-medium text-foreground">
                      {currentFee.toFixed(2)} USDC
                      <span className="text-[10px] text-muted-foreground ml-1">
                        ({(MARKUP_PERCENT * 100).toFixed(0)}%, min {MIN_PLATFORM_FEE_USDC.toFixed(2)})
                      </span>
                    </span>
                  </div>

                  <div className="flex justify-between items-center text-muted-foreground">
                    <span>Net USDC exchanged</span>
                    <span className="font-mono tabular-nums font-medium text-foreground">
                      {Math.max(0, numUSDC - currentFee).toFixed(2)} USDC
                    </span>
                  </div>

                  {baseRate && (
                    <div className="flex justify-between items-center text-muted-foreground">
                      <span>Exchange rate</span>
                      <span className="font-mono tabular-nums font-medium text-foreground">$1 = ₦{baseRate.toLocaleString()}</span>
                    </div>
                  )}

                  <div className="flex justify-between items-center border-t border-border pt-2 font-semibold">
                    <span className="text-muted-foreground">Estimated payout</span>
                    <span className="font-mono tabular-nums text-sm text-emerald-700 dark:text-emerald-400 font-semibold">
                      ~₦{estimatedNaira ? Number(estimatedNaira).toLocaleString() : "—"}
                    </span>
                  </div>

                  <div className="flex justify-between items-center text-muted-foreground">
                    <span>Source network</span>
                    <span className="font-medium text-foreground">
                      {network === "arc" ? "Arc (Native USDC)" : "Solana (SPL USDC)"}
                    </span>
                  </div>

                  <div className="border-t border-border pt-2.5 space-y-1">
                    <p className="text-[10px] text-muted-foreground uppercase font-medium tracking-[0.12em]">
                      Recipient account
                    </p>
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium text-foreground">{confirmAccount?.accountName}</p>
                      <p className="text-xs text-muted-foreground">{confirmAccount?.bank}</p>
                      <p className="text-xs font-mono tabular-nums text-muted-foreground">{confirmAccount?.accountNumber}</p>
                    </div>
                  </div>
                </div>

                {orderError && (
                  <div role="alert" className="rounded-xl bg-destructive/10 border border-destructive/25 p-3 flex items-start gap-3">
                    <AlertCircle className="w-4 h-4 text-destructive dark:text-red-400 shrink-0 mt-0.5" />
                    <div className="flex flex-col">
                      <span className="text-xs font-medium text-destructive dark:text-red-400">Order failed</span>
                      <span className="text-xs text-muted-foreground">{orderError}</span>
                    </div>
                  </div>
                )}

                <DialogFooter className="flex gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1 rounded-full"
                    disabled={creatingOrder}
                    onClick={() => {
                      setIsConfirmOpen(false);
                      setOrderError("");
                      setConfirmAccount(null);
                      setIsDialogOpen(true);
                    }}
                  >
                    Change account
                  </Button>
                  <Button
                    type="button"
                    className="flex-1 rounded-full font-semibold"
                    disabled={creatingOrder}
                    onClick={handleConfirmOrder}
                  >
                    {creatingOrder ? (
                      <><Loader2 className="w-4 h-4 animate-spin mr-2" /> Placing order...</>
                    ) : (
                      "Confirm & send"
                    )}
                  </Button>
                </DialogFooter>
              </>
            ) : (
              <div className="space-y-4 py-2">
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-sm text-emerald-800 dark:text-emerald-300 font-medium">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                    <span>Order successful — USDC sent</span>
                  </div>
                  <div className="flex justify-between items-center text-xs text-muted-foreground">
                    <span>Source network</span>
                    <span className="font-medium text-foreground">
                      {createdOrder?.network === "arc" ? "Arc (Native USDC)" : "Solana (SPL USDC)"}
                    </span>
                  </div>
                  {createdOrder?.accountNumber && (
                    <div className="space-y-0.5">
                      <p className="text-xs text-muted-foreground">Recipient account number</p>
                      <p className="text-sm font-mono tabular-nums font-semibold text-foreground">
                        {createdOrder.accountNumber}
                      </p>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2.5 text-xs text-muted-foreground">
                    {createdOrder?.amount !== undefined && (
                      <div>
                        <p className="font-mono tabular-nums font-medium text-foreground">{createdOrder.amount} USDC</p>
                        <p>Amount sent</p>
                      </div>
                    )}
                    {(() => {
                      const fee = createdOrder?.platformFee ?? createdOrder?.fee ?? currentFee;
                      const rate = createdOrder?.rate ?? baseRate ?? 0;
                      const netUSDC = Math.max(0, (createdOrder?.amount ?? 0) - fee);
                      const finalFiat =
                        createdOrder?.fiatAmount && createdOrder.fiatAmount > 0
                          ? createdOrder.fiatAmount
                          : netUSDC * rate;
                      return (
                        <div>
                          <p className="font-mono tabular-nums font-medium text-foreground">
                            ₦{finalFiat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </p>
                          <p>You receive</p>
                        </div>
                      );
                    })()}
                    {createdOrder?.rate !== undefined && (
                      <div>
                        <p className="font-mono tabular-nums font-medium text-foreground">₦{createdOrder.rate.toLocaleString()}</p>
                        <p>Rate per USDC</p>
                      </div>
                    )}
                    {(() => {
                      const displayFee = createdOrder?.platformFee ?? createdOrder?.fee ?? currentFee;
                      return (
                        <div>
                          <p className="font-mono tabular-nums font-medium text-foreground">{displayFee.toFixed(2)} USDC</p>
                          <p>Fee</p>
                        </div>
                      );
                    })()}
                  </div>
                  {createdOrderId && (
                    <p className="text-xs text-muted-foreground font-mono">Order ID: {createdOrderId}</p>
                  )}
                  {createdOrder?.txHash && (
                    <div className="pt-2 border-t border-emerald-500/20">
                      <a
                        href={
                          createdOrder.network === "arc"
                            ? `https://explorer.arc.io/tx/${createdOrder.txHash}`
                            : `https://solscan.io/tx/${createdOrder.txHash}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground underline underline-offset-4 hover:opacity-80 transition-opacity"
                      >
                        <span>View transaction on {createdOrder.network === "arc" ? "ArcScan" : "Solscan"}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Payout to <span className="font-medium text-foreground">{confirmAccount?.accountName}</span> at{" "}
                    <span className="font-medium text-foreground">{confirmAccount?.bank}</span> sent.
                  </p>
                </div>
                <Button
                  type="button"
                  className="w-full h-10 rounded-full font-semibold"
                  onClick={() => {
                    setIsConfirmOpen(false);
                    setOrderSuccess(false);
                    setConfirmAccount(null);
                    setCreatedOrder(null);
                    setAmountUSDC("");
                  }}
                >
                  Done
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>

        <PajKycModal
          isOpen={isKycModalOpen}
          onClose={() => setIsKycModalOpen(false)}
          pajToken={kycPajToken ?? sessionToken}
          onSuccess={() => {
            setOrderError("");
            toast.success("Identity verified! Tap Confirm to continue.");
          }}
        />
      </div>
    </AppShell>
  );
};

export default SendBankAfrica;
