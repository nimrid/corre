import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  BellOff,
  CheckCheck,
  CheckCircle2,
  ArrowDownLeft,
  Gift,
  AlertTriangle,
  ShieldCheck,
  Sparkles,
  Loader2,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useNotifications, type AppNotification } from "@/hooks/useNotifications";
import { cn } from "@/lib/utils";

function getNotificationIcon(type: AppNotification["type"]) {
  switch (type) {
    case "deposit_received":
    case "withdrawal_claimed":
      return <ArrowDownLeft className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />;
    case "ramp_completed":
    case "kyc_verified":
      return <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />;
    case "ramp_failed":
    case "security_alert":
      return <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />;
    case "referral_reward":
      return <Gift className="h-4 w-4 text-primary" />;
    case "promotion":
      return <Sparkles className="h-4 w-4 text-primary" />;
    default:
      return <ShieldCheck className="h-4 w-4 text-muted-foreground" />;
  }
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const {
    notifications,
    unreadCount,
    isLoading,
    isError,
    refetch,
    markAsRead,
    markAllAsRead,
    markingRead,
    pushStatus,
    pushBusy,
    enablePush,
    disablePush,
  } = useNotifications();

  const handleNotificationClick = (item: AppNotification) => {
    if (!item.readAt) {
      markAsRead(item.id);
    }
    setOpen(false);
    if (item.actionUrl) {
      const safeUrl = /^\/(?!\/|\\)/.test(item.actionUrl)
        ? item.actionUrl
        : "/home";
      navigate(safeUrl);
    }
  };

  const handleTogglePush = async () => {
    if (pushStatus === "subscribed") {
      await disablePush();
      toast.success("Push alerts turned off on this device.");
      return;
    }
    const result = await enablePush();
    if (result.ok) {
      toast.success("Push alerts enabled on this device.");
    } else if (result.error) {
      toast.error(result.error);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={
            unreadCount > 0
              ? `Notifications (${unreadCount} unread)`
              : "Notifications"
          }
          title="Notifications"
          className="relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Bell className="h-3.5 w-3.5" />
          {unreadCount > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground leading-none"
            >
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        className="w-80 sm:w-96 p-0 bg-popover border border-border rounded-2xl shadow-lg overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Alerts</h3>
            <p className="text-[11px] text-muted-foreground">
              Deposits, payouts, claims &amp; account updates
            </p>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              disabled={markingRead}
              onClick={() => markAllAsRead()}
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read
            </button>
          )}
        </div>

        {/* Notification List */}
        <div className="max-h-80 overflow-y-auto divide-y divide-border/60">
          {isLoading ? (
            <div className="py-10 flex items-center justify-center text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          ) : isError ? (
            <div className="px-6 py-10 text-center space-y-2.5">
              <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 mx-auto" />
              <p className="text-sm font-medium text-foreground">Couldn&apos;t load alerts</p>
              <p className="text-xs text-muted-foreground">
                Check your connection and try again.
              </p>
              <button
                type="button"
                onClick={() => void refetch()}
                className="inline-flex items-center justify-center h-7 px-3.5 rounded-full border border-border bg-card text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                Retry
              </button>
            </div>
          ) : notifications.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-1.5">
              <Bell className="h-5 w-5 text-muted-foreground/60 mx-auto" />
              <p className="text-sm font-medium text-foreground">All caught up</p>
              <p className="text-xs text-muted-foreground">
                We&apos;ll alert you here when deposits land, Naira payouts settle, or savings claims finish.
              </p>
            </div>
          ) : (
            notifications.map((item) => {
              const unread = !item.readAt;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNotificationClick(item)}
                  className={cn(
                    "w-full text-left px-4 py-3 flex items-start gap-3 transition-colors hover:bg-muted/60",
                    unread && "bg-muted/30",
                  )}
                >
                  <div className="mt-0.5 h-8 w-8 rounded-full border border-border bg-card flex items-center justify-center shrink-0">
                    {getNotificationIcon(item.type)}
                  </div>
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-foreground leading-snug">
                        {item.title}
                      </p>
                      {unread && (
                        <span
                          aria-label="Unread"
                          className="mt-1 h-2 w-2 rounded-full bg-primary shrink-0"
                        />
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                      {item.body}
                    </p>
                    <p className="text-[10px] text-muted-foreground/80">
                      {formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer: Native Web Push Toggle / iOS Hint */}
        <div className="px-4 py-2.5 border-t border-border bg-muted/30">
          {pushStatus === "prompt" || pushStatus === "subscribed" ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">
                {pushStatus === "subscribed"
                  ? "Device push alerts active"
                  : "Get instant browser push alerts"}
              </span>
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => void handleTogglePush()}
                className={cn(
                  "inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[11px] font-medium transition-colors disabled:opacity-50",
                  pushStatus === "subscribed"
                    ? "border border-border bg-card text-muted-foreground hover:text-foreground"
                    : "bg-primary text-primary-foreground hover:opacity-90",
                )}
              >
                {pushBusy ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : pushStatus === "subscribed" ? (
                  <BellOff className="h-3 w-3" />
                ) : (
                  <Bell className="h-3 w-3" />
                )}
                {pushStatus === "subscribed" ? "Turn off" : "Enable push"}
              </button>
            </div>
          ) : pushStatus === "ios-needs-homescreen" ? (
            <p className="text-[11px] text-muted-foreground leading-snug">
              On iPhone, tap <strong className="text-foreground">Share → Add to Home Screen</strong> for push alerts. Email alerts are active automatically.
            </p>
          ) : pushStatus === "denied" ? (
            <p className="text-[11px] text-muted-foreground leading-snug">
              Browser push is blocked in site settings. Email alerts remain active automatically.
            </p>
          ) : (
            <p className="text-[11px] text-muted-foreground leading-snug">
              Email alerts are sent automatically when you&apos;re away.
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

