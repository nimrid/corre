import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { usePrivy } from "@privy-io/react-auth";
import { RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const AUTH_STALL_TIMEOUT_MS = 8_000;

interface ProtectedRouteProps {
  children: ReactNode;
}

/**
 * Guards authenticated fintech routes without blocking public pages at app boot.
 *
 * Progressive states while Privy initializes (`!ready`):
 *  - 0–8s (online): quiet Bone White layout skeleton matching AppShell (zero scary copy).
 *  - Offline or >8s stall: calm recovery card with "Refresh page".
 *  - `ready && !authenticated`: redirects cleanly to `/`.
 */
export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { ready, authenticated } = usePrivy();
  const location = useLocation();
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [isStalled, setIsStalled] = useState(false);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    if (ready) {
      setIsStalled(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setIsStalled(true);
    }, AUTH_STALL_TIMEOUT_MS);

    return () => window.clearTimeout(timer);
  }, [ready]);

  if (!ready) {
    if (!isOnline || isStalled) {
      return (
        <main className="min-h-screen flex items-center justify-center bg-brand-bg text-foreground px-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 space-y-5 text-center">
            {isOnline ? (
              <img
                src="/corre_logo.png"
                alt="Corre"
                className="h-10 w-10 mx-auto rounded-lg object-contain"
              />
            ) : (
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-muted text-foreground">
                <WifiOff className="h-5 w-5" aria-hidden="true" />
              </div>
            )}

            <div className="space-y-1.5">
              <h1 className="font-serif text-3xl font-normal tracking-tight text-foreground">
                {isOnline ? "Taking longer than usual" : "You're offline"}
              </h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {isOnline
                  ? "We're still verifying your session. You can wait a moment or refresh the page."
                  : "We couldn't reach our authentication service. Your funds remain safe on-chain — check your connection and try again."}
              </p>
            </div>

            <div className="pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full px-5 inline-flex items-center gap-1.5"
                onClick={() => window.location.reload()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh page
              </Button>
            </div>
          </div>
        </main>
      );
    }

    // Quiet Bone White AppShell-shaped skeleton (0–8s normal auth hydration)
    return (
      <div
        aria-busy="true"
        aria-label="Loading your account"
        className="min-h-screen bg-background text-foreground"
      >
        <div className="h-16 border-b border-border bg-background/80 px-4 sm:px-6 flex items-center justify-between max-w-6xl mx-auto">
          <div className="flex items-center gap-3">
            <Skeleton className="h-8 w-8 rounded-lg" />
            <Skeleton className="h-4 w-24 rounded-md" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-8 rounded-full" />
            <Skeleton className="h-8 w-24 rounded-full" />
          </div>
        </div>

        <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
          <div className="space-y-3">
            <Skeleton className="h-3 w-28 rounded" />
            <Skeleton className="h-10 w-64 rounded-lg" />
            <Skeleton className="h-4 w-80 max-w-full rounded" />
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <Skeleton className="h-44 rounded-2xl" />
            <Skeleton className="h-44 rounded-2xl" />
          </div>
        </main>
      </div>
    );
  }

  if (!authenticated) {
    const returnTarget = `${location.pathname}${location.search}`;
    if (
      returnTarget.startsWith("/") &&
      !returnTarget.startsWith("//") &&
      location.pathname !== "/" &&
      !returnTarget.startsWith("/login")
    ) {
      try {
        sessionStorage.setItem("corre_return_to", returnTarget);
      } catch {
        // Ignore storage errors in private browsing
      }
    }
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

