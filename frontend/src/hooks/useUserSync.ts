import { useEffect, useRef } from "react";
import { usePrivy, useWallets as useEvmWallets } from "@privy-io/react-auth";
import { useWallets as useSolanaWallets } from "@privy-io/react-auth/solana";
import { apiFetch } from "@/services/apiClient";

interface SyncWalletPayload {
  address: string;
  chainType: "solana" | "ethereum";
  isLinked: boolean;
  privyWalletId?: string | null;
}

interface PrivyLinkedAccountLike {
  id?: string;
  type?: string;
  chainType?: string;
  chain_type?: string;
  chain?: string;
  address?: string;
}

interface PrivyWalletLike {
  type?: string;
  address?: string;
  walletClientType?: string;
}

/**
 * Syncs the authenticated Privy user and all connected/linked wallets to
 * POST /users/upsert once per session and whenever the user ID or wallet set changes.
 */
export function useUserSync(): void {
  const { ready, authenticated, user } = usePrivy();
  const { wallets: evmWallets, ready: evmWalletsReady } = useEvmWallets();
  const { wallets: solanaWallets, ready: solanaWalletsReady } =
    useSolanaWallets();
  const lastSyncedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!ready || !authenticated || !user) {
      lastSyncedKeyRef.current = null;
      return;
    }

    if (!evmWalletsReady || !solanaWalletsReady) {
      return;
    }

    const walletMap = new Map<string, SyncWalletPayload>();

    const addWallet = (wallet: SyncWalletPayload) => {
      if (!wallet.address) return;
      const normalizedAddress =
        wallet.chainType === "ethereum"
          ? wallet.address.toLowerCase()
          : wallet.address;
      const dedupeKey = `${wallet.chainType}:${normalizedAddress}`;
      if (!walletMap.has(dedupeKey)) {
        walletMap.set(dedupeKey, wallet);
      }
    };

    const linkedAccounts = (user.linkedAccounts ??
      []) as PrivyLinkedAccountLike[];
    const linkedWallets = linkedAccounts.filter(
      (a) => a.type === "wallet" || a.type === "smart_wallet",
    );

    for (const account of linkedWallets) {
      if (!account.address) continue;
      if (
        account.chainType === "solana" ||
        account.chain_type === "solana" ||
        account.chain === "solana"
      ) {
        addWallet({
          address: account.address,
          chainType: "solana",
          isLinked: true,
          privyWalletId: typeof account.id === "string" ? account.id : null,
        });
      } else if (
        account.chainType === "ethereum" ||
        account.chain_type === "ethereum" ||
        account.chain === "ethereum"
      ) {
        addWallet({
          address: account.address,
          chainType: "ethereum",
          isLinked: true,
          privyWalletId: typeof account.id === "string" ? account.id : null,
        });
      }
    }

    for (const wallet of solanaWallets as unknown as PrivyWalletLike[]) {
      if (typeof wallet.address === "string" && wallet.address.length > 0) {
        addWallet({
          address: wallet.address,
          chainType: "solana",
          isLinked: wallet.walletClientType !== "privy",
        });
      }
    }

    for (const wallet of evmWallets as unknown as PrivyWalletLike[]) {
      if (
        wallet.type !== "solana" &&
        wallet.walletClientType !== "solana" &&
        typeof wallet.address === "string" &&
        wallet.address.startsWith("0x")
      ) {
        addWallet({
          address: wallet.address,
          chainType: "ethereum",
          isLinked: wallet.walletClientType !== "privy",
        });
      }
    }

    const wallets = Array.from(walletMap.values());
    // Never upsert with an empty wallet array — prevents wiping existing DB wallets during hydration
    if (wallets.length === 0) {
      return;
    }
    const walletAddressesKey = Array.from(walletMap.keys()).sort().join("|");
    const syncKey = `${user.id}:${walletAddressesKey}`;

    if (lastSyncedKeyRef.current === syncKey) {
      return;
    }

    lastSyncedKeyRef.current = syncKey;

    const syncUser = async () => {
      try {
        const payload = {
          privyUserId: user.id,
          email: user.email?.address ?? null,
          name: user.google?.name ?? null,
          wallets,
          referredByCode: localStorage.getItem("referredByCode"),
        };

        const res = await apiFetch("/users/upsert", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });

        if (!res.ok && lastSyncedKeyRef.current === syncKey) {
          lastSyncedKeyRef.current = null;
        }
      } catch {
        // Swallow errors silently on background sync
        if (lastSyncedKeyRef.current === syncKey) {
          lastSyncedKeyRef.current = null;
        }
      }
    };

    void syncUser();
  }, [
    ready,
    authenticated,
    user,
    evmWallets,
    evmWalletsReady,
    solanaWallets,
    solanaWalletsReady,
  ]);
}
