import type {
  ConnectedStandardSolanaWallet,
  useSignAndSendTransaction,
} from "@privy-io/react-auth/solana";
import { Buffer } from "buffer";
import { getBase58Decoder } from "@solana/kit";
import { apiFetch } from "@/services/apiClient";

type SignAndSendTransactionFn = ReturnType<
  typeof useSignAndSendTransaction
>["signAndSendTransaction"];

interface GasSponsorshipCheckResponse {
  allowed?: boolean;
  reason?: string;
  sponsorshipAllowed?: boolean;
  feePayerAddress?: string;
}

export interface GasSponsorshipResult {
  blockedReason: string | null;
  feePayer: string;
  useGasSponsorship: boolean;
}

interface LuloGenerateResponse {
  transaction?: string;
  tx?: string;
  transactions?: Array<{ transaction?: string }>;
}

interface SponsorTransactionResponse {
  transactionHash?: string;
  error?: string;
}

export interface SignAndSendLuloTransactionParams {
  wallet: ConnectedStandardSolanaWallet;
  signAndSendTransaction: SignAndSendTransactionFn;
  privyUserId?: string;
  amountUSD: number;
  generatePath: string;
  buildPayload: (feePayer: string) => Record<string, unknown>;
  generateErrorLabel: string;
  missingTxErrorMessage: string;
}

export interface SignAndSendLuloTransactionResult {
  blocked: boolean;
  reason?: string;
  signature: string;
}

/**
 * Safely extracts a human-readable message from an unknown thrown value,
 * handling Error instances, wallet/RPC error objects with a `message` field,
 * and plain strings.
 */
export function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    return typeof msg === "string" ? msg : "";
  }
  return typeof err === "string" ? err : "";
}

/**
 * Checks whether the current transaction is eligible for backend gas sponsorship.
 * Falls back to user-paid fees if the eligibility check fails or is unavailable.
 */
export async function checkGasSponsorship(params: {
  owner: string;
  amountUSD: number;
  privyUserId?: string;
}): Promise<GasSponsorshipResult> {
  let feePayer = params.owner;
  let useGasSponsorship = false;

  try {
    const eligibilityResponse = await apiFetch("/gas-sponsorship/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        privyUserId: params.privyUserId,
        amountUSD: params.amountUSD,
      }),
    });

    if (eligibilityResponse.ok) {
      const eligibility =
        (await eligibilityResponse.json()) as GasSponsorshipCheckResponse;
      if (!eligibility.allowed) {
        return {
          blockedReason:
            eligibility.reason || "Transaction not allowed at this time.",
          feePayer,
          useGasSponsorship,
        };
      }
      if (
        eligibility.sponsorshipAllowed !== false &&
        eligibility.feePayerAddress
      ) {
        useGasSponsorship = true;
        feePayer = eligibility.feePayerAddress;
      }
    }
  } catch {
    console.warn("Gas sponsorship check failed, falling back to basic flow");
  }

  return {
    blockedReason: null,
    feePayer,
    useGasSponsorship,
  };
}

async function deserializeForSigning(rawTx: Uint8Array): Promise<Uint8Array> {
  const { Transaction, VersionedTransaction } = await import("@solana/web3.js");
  try {
    return VersionedTransaction.deserialize(rawTx).serialize();
  } catch {
    return Transaction.from(rawTx).serialize({ requireAllSignatures: false });
  }
}

async function submitSponsoredTransaction(
  rawTx: Uint8Array,
  wallet: ConnectedStandardSolanaWallet,
): Promise<string> {
  const txBytes = await deserializeForSigning(rawTx);
  const signedTxResponse = await wallet.signTransaction({
    transaction: txBytes,
  });

  const serializedTransaction = Buffer.from(
    signedTxResponse.signedTransaction,
  ).toString("base64");

  const sponsorRes = await apiFetch("/gas-sponsorship/sponsor-transaction", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transaction: serializedTransaction }),
  });

  if (!sponsorRes.ok) {
    let errText = await sponsorRes.text();
    try {
      const errObj = JSON.parse(errText) as { error?: string };
      errText = errObj.error || errText;
    } catch {
      // Keep raw text error when body is not JSON
    }
    throw new Error(`Sponsorship failed: ${errText}`);
  }

  const sponsorData =
    (await sponsorRes.json()) as SponsorTransactionResponse;
  return sponsorData.transactionHash ?? "";
}

/**
 * Runs the shared Lulo transaction lifecycle:
 * 1. Check backend gas-sponsorship eligibility for `amountUSD`.
 * 2. Generate the serialized Lulo transaction using the resolved `feePayer`.
 * 3. Decode the base64 transaction and either co-sign via `/gas-sponsorship/sponsor-transaction`
 *    or submit directly via Privy `signAndSendTransaction`.
 */
export async function signAndSendLuloTransaction(
  params: SignAndSendLuloTransactionParams,
): Promise<SignAndSendLuloTransactionResult> {
  const {
    wallet,
    signAndSendTransaction,
    privyUserId,
    amountUSD,
    generatePath,
    buildPayload,
    generateErrorLabel,
    missingTxErrorMessage,
  } = params;

  const sponsorship = await checkGasSponsorship({
    owner: wallet.address,
    amountUSD,
    privyUserId,
  });

  if (sponsorship.blockedReason) {
    return {
      blocked: true,
      reason: sponsorship.blockedReason,
      signature: "",
    };
  }

  const res = await apiFetch(generatePath, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(buildPayload(sponsorship.feePayer)),
  });

  if (!res.ok) {
    throw new Error(`Failed to generate ${generateErrorLabel}: ${res.status}`);
  }

  const data = (await res.json()) as LuloGenerateResponse;
  const encodedTx =
    data?.transaction ||
    data?.tx ||
    data?.transactions?.[0]?.transaction;

  if (!encodedTx || typeof encodedTx !== "string") {
    throw new Error(missingTxErrorMessage);
  }

  const rawTx = Uint8Array.from(atob(encodedTx), (c) => c.charCodeAt(0));

  if (sponsorship.useGasSponsorship) {
    const signature = await submitSponsoredTransaction(rawTx, wallet);
    return { blocked: false, signature };
  }

  const result = await signAndSendTransaction({
    transaction: rawTx,
    wallet,
  });
  const sig = result?.signature;
  const decodedSig =
    sig instanceof Uint8Array
      ? getBase58Decoder().decode(sig)
      : typeof sig === "string"
        ? sig
        : "";
  return {
    blocked: false,
    signature: decodedSig,
  };
}
