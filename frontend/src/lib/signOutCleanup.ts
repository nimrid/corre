import type { QueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/services/apiClient";

async function findPushSwRegistration(): Promise<ServiceWorkerRegistration | undefined> {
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

/**
 * Cleans up user-scoped client state on manual sign-out or session lock:
 * - Unsubscribes any active Web Push subscription on /push-sw.js
 * - Clears React Query cache
 * - Removes all `paj_*` keys from localStorage and active Naira on-ramp session keys
 */
export async function cleanupOnSignOut(queryClient?: QueryClient): Promise<void> {
  try {
    const reg = await findPushSwRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await apiFetch("/notifications/push/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
  } catch {
    // Best-effort cleanup
  }

  try {
    queryClient?.clear();
  } catch {
    // Ignore cache clear errors
  }

  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem("corre_last_active_timestamp");
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && key.startsWith("paj_")) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage errors
  }

  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem("corre_active_onramp_order");
      sessionStorage.removeItem("corre_return_to");
      const sessionKeysToRemove: string[] = [];
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith("paj_")) {
          sessionKeysToRemove.push(key);
        }
      }
      for (const key of sessionKeysToRemove) {
        sessionStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage errors
  }
}
