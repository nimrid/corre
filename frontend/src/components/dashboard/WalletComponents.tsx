import { QrCode } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";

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
