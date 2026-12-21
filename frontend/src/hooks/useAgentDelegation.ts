import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePrivy, useSigners } from "@privy-io/react-auth";
import { toast } from "sonner";

export interface PrivySolanaWalletAccount {
  type?: string;
  chainType?: string;
  chain_type?: string;
  address?: string;
  walletClientType?: string;
  delegated?: boolean;
}

export interface DelegationActionOptions {
  silent?: boolean;
}

export interface UseAgentDelegationResult {
  solWallet: PrivySolanaWalletAccount | undefined;
  solanaAddress: string | undefined;
  isDelegated: boolean;
  authorizing: boolean;
  error: string | null;
  authorizeAgent: (options?: DelegationActionOptions) => Promise<boolean>;
  ensureAgentDelegated: (options?: DelegationActionOptions) => Promise<boolean>;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (typeof err === "string" && err.trim()) {
    return err;
  }
  return "Please try again.";
}

/**
 * Unifies Privy embedded Solana wallet lookup and Key Quorum signer delegation.
 */
export function useAgentDelegation(): UseAgentDelegationResult {
  const { authenticated, user } = usePrivy();
  const { addSigners } = useSigners();

  const [authorizing, setAuthorizing] = useState(false);
  const [justAuthorized, setJustAuthorized] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const authorizingRef = useRef(false);

  const solWallet = useMemo<PrivySolanaWalletAccount | undefined>(() => {
    const accounts = (user?.linkedAccounts ?? []) as PrivySolanaWalletAccount[];
    return accounts.find(
      (a) =>
        (a.type === "wallet" || a.type === "solana") &&
        (a.chainType === "solana" ||
          a.chain_type === "solana" ||
          (Boolean(a.address) && !a.address?.startsWith("0x"))) &&
        a.walletClientType === "privy",
    );
  }, [user?.linkedAccounts]);

  const solanaAddress = solWallet?.address;

  useEffect(() => {
    setJustAuthorized(false);
    setError(null);
  }, [authenticated, solanaAddress]);

  const isDelegated = Boolean(
    solWallet && (solWallet.delegated === true || justAuthorized),
  );

  const authorizeAgent = useCallback(
    async (options?: DelegationActionOptions): Promise<boolean> => {
      const silent = options?.silent ?? false;
      if (authorizingRef.current) return false;

      setError(null);

      if (!solanaAddress) {
        const msg = "No embedded Solana wallet found on your account.";
        setError(msg);
        if (!silent) {
          toast.error("Authorization unavailable", { description: msg });
        }
        return false;
      }

      if (typeof addSigners !== "function") {
        const msg = "Your session does not support signer delegation.";
        setError(msg);
        if (!silent) {
          toast.error("Authorization unavailable", { description: msg });
        }
        return false;
      }

      const rawSignerId = import.meta.env.VITE_PRIVY_SIGNER_ID;
      const signerId =
        typeof rawSignerId === "string" ? rawSignerId.trim() : "";

      if (!signerId) {
        const msg = "Privy signer configuration is missing (VITE_PRIVY_SIGNER_ID).";
        setError(msg);
        if (!silent) {
          toast.error("Authorization unavailable", { description: msg });
        }
        return false;
      }

      authorizingRef.current = true;
      setAuthorizing(true);
      try {
        await addSigners({
          address: solanaAddress,
          signers: [{ signerId }],
        });
        setJustAuthorized(true);
        if (!silent) {
          toast.success("AI Agent authorized", {
            description:
              "Corre AI can now run transactions you approve in chat.",
          });
        }
        return true;
      } catch (err: unknown) {
        const message = getErrorMessage(err);
        setError(message);
        if (silent) {
          console.warn("[useAgentDelegation] Agent delegation skipped:", err);
        } else {
          console.error("Failed to authorize agent:", err);
          toast.error("Authorization failed", {
            description: message,
          });
        }
        return false;
      } finally {
        authorizingRef.current = false;
        setAuthorizing(false);
      }
    },
    [solanaAddress, addSigners],
  );

  const ensureAgentDelegated = useCallback(
    async (options?: DelegationActionOptions): Promise<boolean> => {
      if (!solanaAddress) return false;
      if (isDelegated) return true;
      return authorizeAgent({ silent: options?.silent ?? true });
    },
    [solanaAddress, isDelegated, authorizeAgent],
  );

  return {
    solWallet,
    solanaAddress,
    isDelegated,
    authorizing,
    error,
    authorizeAgent,
    ensureAgentDelegated,
  };
}
