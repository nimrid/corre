import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { usePrivy } from "@privy-io/react-auth";
import { Lock, LogOut } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { SessionLockReason } from "@/hooks/useSessionMonitor";

interface SessionExpiredModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lockReason?: SessionLockReason;
  warningSecondsLeft?: number | null;
  onStaySignedIn?: () => void;
  onSignOutNow?: () => void;
  onReconnect?: () => void;
}

function formatCountdown(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function SessionExpiredModal({
  open,
  onOpenChange,
  lockReason = "inactivity",
  warningSecondsLeft = null,
  onStaySignedIn,
  onSignOutNow,
  onReconnect,
}: SessionExpiredModalProps) {
  const { login, authenticated } = usePrivy();
  const navigate = useNavigate();

  const handleReconnect = () => {
    try {
      login();
      onReconnect?.();
    } catch (error) {
      console.error("[SessionExpiredModal] Reconnect failed:", error);
    }
  };

  const handleReturnHome = () => {
    onOpenChange(false);
    navigate("/", { replace: true });
  };

  // Auto-dismiss once re-authenticated
  useEffect(() => {
    if (authenticated && open) {
      onOpenChange(false);
    }
  }, [authenticated, open, onOpenChange]);

  // 1. Hard Lock Screen — completely obscures portfolio data; cannot be dismissed by clicking outside or pressing Escape
  if (open) {
    const reasonText =
      lockReason === "unauthorized"
        ? "Your session expired and needs fresh verification. Sign back in to access your account."
        : lockReason === "manual"
          ? "You signed out of Corre. Sign back in whenever you're ready."
          : "For your security, you were signed out after 15 minutes of inactivity and your session data was cleared.";

    return (
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="session-locked-title"
        aria-describedby="session-locked-desc"
        className="fixed inset-0 z-50 flex items-center justify-center bg-brand-bg px-4"
      >
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center space-y-5">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-muted text-foreground">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>

          <div className="space-y-2">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              SESSION LOCKED
            </p>
            <h1
              id="session-locked-title"
              className="font-serif text-3xl font-normal tracking-tight text-foreground"
            >
              Sign back in to continue
            </h1>
            <p
              id="session-locked-desc"
              className="text-sm text-muted-foreground leading-relaxed"
            >
              {reasonText}
            </p>
          </div>

          <div className="flex flex-col gap-2.5 pt-2">
            <Button
              type="button"
              className="w-full rounded-full"
              onClick={handleReconnect}
            >
              Sign back in
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="w-full rounded-full text-muted-foreground hover:text-foreground"
              onClick={handleReturnHome}
            >
              Return to home
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // 2. Pre-Expiry Warning Dialog (shown 2 minutes before lock)
  const showWarning = warningSecondsLeft !== null && warningSecondsLeft > 0;

  return (
    <Dialog open={showWarning} onOpenChange={() => {}}>
      <DialogContent
        className="sm:max-w-md rounded-2xl border-border bg-card p-6 sm:p-7 [&>button]:hidden"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="space-y-3">
          <img
            src="/corre_logo.png"
            alt="Corre"
            className="h-9 w-9 mx-auto rounded-lg object-contain"
          />
          <DialogTitle className="text-center font-serif text-2xl font-normal tracking-tight text-foreground">
            Still there?
          </DialogTitle>
          <DialogDescription className="text-center text-sm text-muted-foreground leading-relaxed">
            For your security, Corre will lock your session in{" "}
            <span className="font-mono tabular-nums font-semibold text-foreground">
              {warningSecondsLeft ? formatCountdown(warningSecondsLeft) : "0:00"}
            </span>
            .
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-3 mt-5">
          <Button
            type="button"
            variant="outline"
            className="flex-1 rounded-full inline-flex items-center justify-center gap-1.5"
            onClick={onSignOutNow}
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sign out
          </Button>
          <Button
            type="button"
            className="flex-1 rounded-full"
            onClick={onStaySignedIn}
          >
            Stay signed in
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
