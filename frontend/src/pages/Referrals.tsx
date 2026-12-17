import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { usePrivy } from "@privy-io/react-auth";
import { format } from "date-fns";
import { ArrowLeft, CheckCircle2, Copy, Gift, UserPlus } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { apiFetch } from "@/services/apiClient";
import { formatReferralName } from "@/utils/moneyMovementHelpers";

type Action = {
  actionType: string;
  points: number;
};

type Fren = {
  name: string;
  joinDate: string;
  actions: Action[];
};

type ReferralData = {
  referralCode: string;
  totalPoints: number;
  frens: Fren[];
};

const ACTION_LABELS: Record<string, string> = {
  SIGNUP: "Sign Up",
  DEPOSIT_SHIELDED: "Deposit Shielded Save",
  DEPOSIT_STANDARD: "Deposit Standard Save",
  BUY_US_STOCK: "Buy US Stocks",
  BUY_PRIVATE_MARKET: "Buy Private Market",
};

const Referrals = () => {
  const { ready, authenticated, login, user } = usePrivy();
  const { toast } = useToast();

  const [data, setData] = useState<ReferralData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      if (!ready || !authenticated || !user?.id) return;

      try {
        setLoading(true);
        const res = await apiFetch(`/users/${user.id}/referral`);
        if (res.ok) {
          const json = await res.json();
          setData(json);
        }
      } catch (err) {
        console.error("Error fetching referral data:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [ready, authenticated, user?.id]);

  const copyLink = () => {
    if (!data) return;
    const link = `${window.location.origin}/r/${data.referralCode}`;
    navigator.clipboard.writeText(link);
    toast({ title: "Copied!", description: "Referral link copied to clipboard." });
  };

  if (!ready) {
    return (
      <AppShell subtitle="Referrals" maxWidth="default">
        <div className="space-y-6">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-36 w-full rounded-2xl" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <Skeleton className="h-48 rounded-2xl" />
            <Skeleton className="h-48 rounded-2xl" />
          </div>
        </div>
      </AppShell>
    );
  }

  if (!authenticated) {
    return (
      <AppShell subtitle="Referrals" maxWidth="default">
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-3">
            <Link
              to="/home"
              className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Home</span>
            </Link>
          </div>

          <div className="rounded-2xl border border-border bg-card p-8 sm:p-10 text-center space-y-4 max-w-xl mx-auto">
            <div className="w-12 h-12 rounded-xl border border-border bg-muted text-foreground flex items-center justify-center mx-auto">
              <Gift className="w-5 h-5" />
            </div>
            <div className="space-y-1.5 max-w-md mx-auto">
              <h1 className="font-serif text-3xl font-normal tracking-tight text-foreground">
                Invite friends to Corre
              </h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Log in to view your personal referral link, track invited friends, and see the points you&apos;ve earned.
              </p>
            </div>
            <div className="pt-2">
              <Button
                type="button"
                className="rounded-full px-6"
                onClick={() => login()}
              >
                Log in to view referrals
              </Button>
            </div>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell subtitle="Referrals" maxWidth="default">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/home"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </Link>
        </div>

        {/* Warm Editorial Header Band */}
        <header className="rounded-2xl border border-border bg-brand-bg p-6 sm:p-8 space-y-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            REFERRALS
          </p>
          <div className="space-y-2">
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
              Referrals
            </h1>
            <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
              Invite friends to Corre and earn points when they sign up, save, or invest.
            </p>
          </div>
        </header>

        {loading ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <Skeleton className="h-48 rounded-2xl" />
              <Skeleton className="h-48 rounded-2xl" />
            </div>
            <Skeleton className="h-56 rounded-2xl" />
          </div>
        ) : data ? (
          <>
            {/* Top Cards: Points and Referral Link */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Points Card */}
              <div className="rounded-2xl border border-border bg-card p-6 flex flex-col justify-between">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                    <Gift className="w-3.5 h-3.5" />
                    <span>Total Points</span>
                  </div>
                  <div className="mt-3 font-mono tabular-nums text-5xl font-semibold tracking-tight text-foreground">
                    {data.totalPoints}
                  </div>
                </div>

                <div className="mt-6">
                  <span className="inline-flex items-center rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
                    Rewards redemption coming soon
                  </span>
                </div>
              </div>

              {/* Link Card */}
              <div className="rounded-2xl border border-border bg-card p-6 flex flex-col justify-between">
                <div className="space-y-3">
                  <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
                    Your referral link
                  </h2>
                  <div className="p-3.5 rounded-xl bg-muted/50 border border-border font-mono text-xs sm:text-sm break-all text-foreground">
                    {window.location.origin}/r/{data.referralCode}
                  </div>
                </div>

                <Button
                  type="button"
                  className="w-full mt-5 rounded-full gap-2 font-medium"
                  onClick={copyLink}
                >
                  <Copy className="w-4 h-4" />
                  <span>Copy link</span>
                </Button>
              </div>
            </div>

            {/* Invited Friends List */}
            <section aria-label="Invited friends" className="space-y-4 pt-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-muted-foreground" />
                  <span>Invited friends</span>
                </h2>
                <span className="text-xs font-mono tabular-nums text-muted-foreground">
                  {data.frens.length}
                </span>
              </div>

              {data.frens.length === 0 ? (
                <div className="rounded-2xl border border-border bg-card p-10 text-center space-y-3">
                  <div className="w-11 h-11 rounded-xl border border-border bg-muted text-muted-foreground flex items-center justify-center mx-auto">
                    <UserPlus className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-medium text-foreground">
                    No invited friends yet
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Share your referral link to start earning points.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {data.frens.map((fren, idx) => (
                    <div
                      key={idx}
                      className="rounded-2xl border border-border bg-card p-5 space-y-4"
                    >
                      <div className="flex items-center justify-between border-b border-border pb-4 gap-4">
                        <div className="min-w-0">
                          <div className="font-semibold text-base text-foreground truncate">
                            {formatReferralName(fren.name)}
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            Joined {format(new Date(fren.joinDate), "MMM d, yyyy")}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs text-muted-foreground">Earned</div>
                          <div className="font-mono tabular-nums text-base font-semibold text-foreground">
                            {fren.actions.reduce((acc, act) => acc + act.points, 0)} pts
                          </div>
                        </div>
                      </div>

                      {fren.actions.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {fren.actions.map((act, i) => (
                            <div
                              key={i}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-muted/60 text-xs font-medium text-foreground border border-border"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                              <span>{ACTION_LABELS[act.actionType] || act.actionType}</span>
                              <span className="font-mono tabular-nums font-semibold text-foreground ml-1">
                                +{act.points}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-xs text-muted-foreground">
                          No actions completed yet.
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : (
          <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-destructive dark:text-red-400">
            Failed to load referral data.
          </div>
        )}
      </div>
    </AppShell>
  );
};

export default Referrals;
