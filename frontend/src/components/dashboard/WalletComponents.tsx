import { useState, useEffect } from "react";
import { useToast } from "@/hooks/use-toast";
import { Copy, QrCode } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";
import { Balance } from "./BalanceComponents";

export const WalletQRDialog = ({ address, label }: { address: string; label: string }) => {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title="Show QR Code"
        >
          <QrCode className="w-4 h-4" />
        </button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md rounded-2xl border-border bg-card flex flex-col items-center">
        <DialogHeader className="w-full">
          <DialogTitle className="text-center font-serif text-2xl font-normal tracking-tight">
            {label} QR Code
          </DialogTitle>
        </DialogHeader>
        <div className="bg-white p-4 rounded-xl border border-border mt-4">
          <QRCodeSVG value={address} size={256} level="H" />
        </div>
        <p className="mt-4 font-mono text-xs text-center break-all text-muted-foreground max-w-xs">
          {address}
        </p>
        <Button
          type="button"
          className="mt-4 w-full rounded-full"
          onClick={() => navigator.clipboard.writeText(address)}
        >
          Copy Address
        </Button>
      </DialogContent>
    </Dialog>
  );
};

export const WalletRow = ({
  wallet,
  chainLabel = "Solana",
  chain,
}: {
  wallet: any;
  chainLabel?: string;
  chain?: "solana" | "arc";
}) => {
  const { toast } = useToast();
  const [resolvedAddress, setResolvedAddress] = useState<string | undefined>(wallet.address);

  useEffect(() => {
    let mounted = true;
    const resolve = async () => {
      try {
        if (typeof wallet.getAddress === 'function') {
          const addr = await wallet.getAddress();
          if (mounted && addr) {
            setResolvedAddress(addr);
            return;
          }
        }
      } catch {
        // Ignore resolution error
      }
      try {
        if (mounted && wallet.address) setResolvedAddress(wallet.address);
      } catch {
        // Fallback error
      }
    };
    resolve();
    return () => { mounted = false; };
  }, [wallet]);

  const truncateAddress = (addr: string) => {
    if (!addr) return "";
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  };

  const handleCopy = (addr: string) => {
    navigator.clipboard.writeText(addr).then(() => {
      toast({
        title: "Copied!",
        description: "Address copied to clipboard",
        duration: 2000,
      });
    }).catch(() => { });
  };

  const clientType =
    wallet.walletClientType === "privy"
      ? "Embedded"
      : wallet.walletClientType || "Embedded";

  return (
    <div className="flex justify-between items-center p-4 rounded-2xl bg-card hover:bg-muted/50 border border-border hover:border-foreground/20 transition-colors group">
      <div className="flex-1 min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground mb-1">
          {clientType} · {chainLabel}
        </p>
        <div className="flex items-center gap-2">
          <p className="font-mono text-sm font-medium text-foreground truncate max-w-[200px]">
            {resolvedAddress ? truncateAddress(resolvedAddress) : 'Resolving...'}
          </p>
          {resolvedAddress && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleCopy(resolvedAddress)}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Copy Address"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <WalletQRDialog address={resolvedAddress} label={`${chainLabel} (${clientType})`} />
            </div>
          )}
        </div>
      </div>
      <div className="text-right text-foreground">
        <Balance
          wallet={wallet}
          address={resolvedAddress}
          chain={chain || (chainLabel.toLowerCase() === "arc" ? "arc" : "solana")}
        />
      </div>
    </div>
  );
};

export const LinkedWalletRow = ({
  account,
  chainLabel,
  chain,
}: {
  account: any;
  chainLabel?: string;
  chain?: "solana" | "arc";
}) => {
  const { toast } = useToast();
  const address = account.address as string | undefined;

  const truncateAddress = (addr: string) => {
    if (!addr) return "";
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  };

  const handleCopy = (addr: string) => {
    navigator.clipboard.writeText(addr).then(() => {
      toast({
        title: "Copied!",
        description: "Address copied to clipboard",
        duration: 2000,
      });
    }).catch(() => { });
  };

  return (
    <div className="flex justify-between items-center p-4 rounded-2xl bg-card hover:bg-muted/50 border border-border hover:border-foreground/20 transition-colors group">
      <div className="flex-1 min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground mb-1">
          Linked · {chainLabel ?? account.chainType ?? account.chain ?? "Solana"}
        </p>
        <div className="flex items-center gap-2">
          <p className="font-mono text-sm font-medium text-foreground">
            {address ? truncateAddress(address) : "Unknown address"}
          </p>
          {address && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleCopy(address)}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Copy Address"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <WalletQRDialog address={address} label={`${chainLabel ?? "Linked"} Wallet`} />
            </div>
          )}
        </div>
      </div>
      <div className="text-right text-foreground">
        <Balance
          wallet={account}
          address={address}
          chain={chain || (chainLabel?.toLowerCase() === "arc" ? "arc" : "solana")}
        />
      </div>
    </div>
  );
};
