import { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePrivy } from "@privy-io/react-auth";
import { apiFetch } from "@/services/apiClient";

export interface AppNotification {
  id: number;
  type:
    | "deposit_received"
    | "ramp_completed"
    | "ramp_failed"
    | "withdrawal_claimed"
    | "referral_reward"
    | "kyc_verified"
    | "security_alert"
    | string;
  title: string;
  body: string;
  actionUrl: string | null;
  readAt: string | null;
  createdAt: string;
}

interface NotificationsResponse {
  notifications: AppNotification[];
  unreadCount: number;
}

export type PushSupportState =
  | "loading"
  | "unsupported"
  | "ios-needs-homescreen"
  | "unconfigured"
  | "denied"
  | "subscribed"
  | "prompt";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function applicationServerKeysMatch(
  existingKey: ArrayBuffer | null | undefined,
  expectedBytes: Uint8Array,
): boolean {
  if (!existingKey) return false;
  const existingBytes = new Uint8Array(existingKey);
  if (existingBytes.length !== expectedBytes.length) return false;
  for (let i = 0; i < existingBytes.length; i += 1) {
    if (existingBytes[i] !== expectedBytes[i]) return false;
  }
  return true;
}

async function getPushSwRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return undefined;
  }
  const registrations = await navigator.serviceWorker.getRegistrations();
  return registrations.find((reg) => {
    const scriptURL =
      reg.active?.scriptURL ||
      reg.installing?.scriptURL ||
      reg.waiting?.scriptURL ||
      "";
    return scriptURL.endsWith("/push-sw.js");
  });
}

async function waitForServiceWorkerActive(
  registration: ServiceWorkerRegistration,
): Promise<void> {
  if (registration.active?.state === "activated") return;
  const worker =
    registration.installing || registration.waiting || registration.active;
  if (!worker || worker.state === "activated") return;

  await new Promise<void>((resolve, reject) => {
    const onStateChange = () => {
      if (worker.state === "activated") {
        worker.removeEventListener("statechange", onStateChange);
        resolve();
      } else if (worker.state === "redundant") {
        worker.removeEventListener("statechange", onStateChange);
        reject(new Error("Push service worker failed to activate."));
      }
    };
    worker.addEventListener("statechange", onStateChange);
  });
}

async function awaitSwCleanup(): Promise<void> {
  if (typeof window === "undefined") return;
  const cleanupPromise = (
    window as Window & { __correSwCleanupPromise?: Promise<void> }
  ).__correSwCleanupPromise;
  if (cleanupPromise) {
    await cleanupPromise.catch(() => {});
  }
}

export function useNotifications() {
  const { ready, authenticated, user } = usePrivy();
  const queryClient = useQueryClient();

  const [pushStatus, setPushStatus] = useState<PushSupportState>("loading");
  const [pushBusy, setPushBusy] = useState(false);

  const query = useQuery<NotificationsResponse>({
    queryKey: ["notifications", user?.id],
    enabled: ready && authenticated,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const res = await apiFetch("/notifications");
      if (!res.ok) {
        throw new Error("Failed to load notifications");
      }
      return (await res.json()) as NotificationsResponse;
    },
  });

  const markReadMutation = useMutation({
    mutationFn: async (payload: { id?: number; all?: boolean }) => {
      const res = await apiFetch("/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Failed to update notification");
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications", user?.id] });
    },
  });

  const detectPushStatus = useCallback(async () => {
    if (typeof window === "undefined") return;

    if (isIosDevice() && !isStandalonePwa()) {
      setPushStatus("ios-needs-homescreen");
      return;
    }

    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      typeof Notification === "undefined"
    ) {
      setPushStatus("unsupported");
      return;
    }

    if (Notification.permission === "denied") {
      setPushStatus("denied");
      return;
    }

    try {
      await awaitSwCleanup();

      const vapidRes = await apiFetch("/notifications/vapid-public-key");
      const vapidData = vapidRes.ok ? ((await vapidRes.json()) as { pushEnabled?: boolean }) : null;
      if (!vapidData?.pushEnabled) {
        setPushStatus("unconfigured");
        return;
      }

      const existingReg = await getPushSwRegistration();
      const sub = await existingReg?.pushManager.getSubscription();
      setPushStatus(sub ? "subscribed" : "prompt");
    } catch {
      setPushStatus("unconfigured");
    }
  }, []);

  useEffect(() => {
    if (!ready || !authenticated) {
      setPushStatus("loading");
      return;
    }
    void detectPushStatus();
  }, [ready, authenticated, detectPushStatus]);

  const enablePush = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    setPushBusy(true);
    try {
      if (typeof Notification === "undefined") {
        setPushStatus("unsupported");
        return { ok: false, error: "Browser notifications are not supported." };
      }

      const permission =
        Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission;
      if (permission !== "granted") {
        setPushStatus(permission === "denied" ? "denied" : "prompt");
        return { ok: false, error: "Browser notification permission was not granted." };
      }

      await awaitSwCleanup();

      const vapidRes = await apiFetch("/notifications/vapid-public-key");
      const vapidData = vapidRes.ok
        ? ((await vapidRes.json()) as { publicKey?: string | null; pushEnabled?: boolean })
        : null;
      if (!vapidData?.pushEnabled || !vapidData.publicKey) {
        setPushStatus("unconfigured");
        return { ok: false, error: "Web Push is not configured on the server yet." };
      }

      const registration = await navigator.serviceWorker.register("/push-sw.js", { scope: "/" });
      await waitForServiceWorkerActive(registration);

      const expectedKeyBytes = urlBase64ToUint8Array(vapidData.publicKey);
      let subscription = await registration.pushManager.getSubscription();
      if (
        subscription &&
        !applicationServerKeysMatch(subscription.options.applicationServerKey, expectedKeyBytes)
      ) {
        await subscription.unsubscribe().catch(() => {});
        subscription = null;
      }

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKeyBytes,
        });
      }

      const subJson = subscription.toJSON();
      const saveRes = await apiFetch("/notifications/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          keys: subJson.keys,
        }),
      });
      if (!saveRes.ok) {
        await subscription.unsubscribe().catch(() => {});
        setPushStatus("prompt");
        throw new Error("Could not register push subscription on server.");
      }

      setPushStatus("subscribed");
      return { ok: true };
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to enable push alerts.",
      };
    } finally {
      setPushBusy(false);
    }
  }, []);

  const disablePush = useCallback(async (): Promise<void> => {
    setPushBusy(true);
    try {
      const reg = await getPushSwRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await apiFetch("/notifications/push/unsubscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
      setPushStatus("prompt");
    } finally {
      setPushBusy(false);
    }
  }, []);

  return {
    notifications: query.data?.notifications ?? [],
    unreadCount: query.data?.unreadCount ?? 0,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
    markAsRead: (id: number) => markReadMutation.mutate({ id }),
    markAllAsRead: () => markReadMutation.mutate({ all: true }),
    markingRead: markReadMutation.isPending,
    pushStatus,
    pushBusy,
    enablePush,
    disablePush,
  };
}

