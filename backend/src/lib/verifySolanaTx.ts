import { Connection } from "@solana/web3.js";

const SOLANA_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,100}$/;

function getSolanaRpcUrl(): string {
  const candidates = [
    process.env.SOLANA_RPC_URL,
    process.env.HELIUS_RPC_URL,
    process.env.VITE_SOLANA_RPC,
    process.env.VITE_HELIUS_RPC_URL,
    "https://api.mainnet-beta.solana.com",
  ];
  for (const raw of candidates) {
    const cleaned = raw?.replace(/^['"]|['"]$/g, "").trim();
    if (cleaned && (cleaned.startsWith("http://") || cleaned.startsWith("https://"))) {
      return cleaned;
    }
  }
  return "https://api.mainnet-beta.solana.com";
}

/**
 * Verifies that a Solana transaction signature exists on-chain, succeeded
 * (`meta.err === null`), and optionally involved `expectedWallet` in its
 * account keys. Used before awarding referral points so spoofed or fabricated
 * client POSTs cannot farm points.
 */
export async function verifyConfirmedSolanaTx(
  txSignature: string | null | undefined,
  expectedWallet?: string | null,
): Promise<boolean> {
  if (!txSignature || !SOLANA_SIG_RE.test(txSignature.trim())) {
    return false;
  }

  try {
    const connection = new Connection(getSolanaRpcUrl(), "confirmed");
    const tx = await connection.getTransaction(txSignature.trim(), {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    if (!tx || !tx.meta || tx.meta.err !== null) {
      return false;
    }

    const expected = expectedWallet?.trim();
    if (expected) {
      const accountKeys =
        tx.transaction.message.version === "legacy"
          ? tx.transaction.message.getAccountKeys()
          : tx.transaction.message.getAccountKeys({
              accountKeysFromLookups: tx.meta.loadedAddresses,
            });
      const involved = accountKeys
        .keySegments()
        .some((segment) => segment.some((key) => key.toBase58() === expected));
      if (!involved) {
        return false;
      }
    }

    return true;
  } catch (err) {
    console.warn("[VerifySolanaTx] RPC lookup failed for signature:", err);
    return false;
  }
}

