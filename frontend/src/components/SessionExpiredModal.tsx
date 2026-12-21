import { useEffect } from "react";
import { usePrivy } from "@privy-io/react-auth";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface SessionExpiredModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReconnect?: () => void;
}

export function SessionExpiredModal({
  open,
  onOpenChange,
  onReconnect,
}: SessionExpiredModalProps) {
  const { login, authenticated } = usePrivy();

  const handleReconnect = () => {
    // Dismiss the dialog first so Radix releases its focus trap and body locks,
    // allowing the Privy login modal to receive pointer and keyboard events.
    onOpenChange(false);

    setTimeout(() => {
      try {
        login();
        onReconnect?.();
      } catch (error) {
        console.error("[SessionExpiredModal] Reconnect failed:", error);
      }
    }, 50);
  };

  // Auto-close when authenticated
  useEffect(() => {
    if (authenticated && open) {
      onOpenChange(false);
    }
  }, [authenticated, open, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md rounded-2xl border-border bg-card p-6 sm:p-7">
        <DialogHeader className="space-y-3">
          <img
            src="/corre_logo.png"
            alt="Corre"
            className="h-10 w-10 mx-auto rounded-lg object-contain"
          />
          <DialogTitle className="text-center font-serif text-2xl font-normal tracking-tight text-foreground">
            Session timed out
          </DialogTitle>
          <DialogDescription className="text-center text-sm text-muted-foreground leading-relaxed">
            For your security, you were signed out after 1 hour of inactivity. Reconnect to continue.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-3 mt-5">
          <Button
            type="button"
            variant="outline"
            className="flex-1 rounded-full"
            onClick={() => onOpenChange(false)}
          >
            Not now
          </Button>
          <Button
            type="button"
            className="flex-1 rounded-full"
            onClick={handleReconnect}
          >
            Reconnect
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
