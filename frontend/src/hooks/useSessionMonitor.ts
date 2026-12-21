import { useEffect, useState, useCallback, useRef } from "react";
import { usePrivy } from "@privy-io/react-auth";

const INACTIVITY_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes (fintech standard)
const WARNING_BEFORE_MS = 2 * 60 * 1000; // 2-minute countdown warning before lock
const STORAGE_ACTIVITY_KEY = "corre_last_active_timestamp";
const STORAGE_LOCK_KEY = "corre_session_locked_at";
const THROTTLE_MS = 10_000; // Write activity timestamp at most once per 10s

export type SessionLockReason = "inactivity" | "unauthorized" | "manual";

interface UseSessionMonitorOptions {
  onSessionLocked?: () => void;
}

export function useSessionMonitor(options?: UseSessionMonitorOptions) {
  const [sessionExpired, setSessionExpired] = useState(false);
  const [lockReason, setLockReason] = useState<SessionLockReason>("inactivity");
  const [warningSecondsLeft, setWarningSecondsLeft] = useState<number | null>(null);
  const { getAccessToken, authenticated, logout } = usePrivy();
  const lastWriteRef = useRef<number>(Date.now());
  const logoutRef = useRef(logout);
  const getAccessTokenRef = useRef(getAccessToken);
  const onSessionLockedRef = useRef(options?.onSessionLocked);
  const lockingRef = useRef(false);

  useEffect(() => {
    logoutRef.current = logout;
    getAccessTokenRef.current = getAccessToken;
    onSessionLockedRef.current = options?.onSessionLocked;
  });

  const lockSession = useCallback(async (reason: SessionLockReason, broadcast = true) => {
    if (lockingRef.current) return;
    lockingRef.current = true;

    setWarningSecondsLeft(null);
    setLockReason(reason);
    setSessionExpired(true);

    try {
      localStorage.removeItem(STORAGE_ACTIVITY_KEY);
      if (broadcast) {
        localStorage.setItem(STORAGE_LOCK_KEY, Date.now().toString());
      }
      // Clear cached PAJ session tokens from localStorage on lock
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith("paj_")) {
          localStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore storage access errors in private browsing modes
    }

    try {
      onSessionLockedRef.current?.();
    } catch {
      // Ignore cache clear errors
    }

    try {
      if (logoutRef.current) {
        await logoutRef.current();
      }
    } catch (error) {
      console.error("[SessionMonitor] Logout failed:", error);
    } finally {
      lockingRef.current = false;
    }
  }, []);

  // Reset activity timestamp (used by user interaction and "Stay signed in" button)
  const staySignedIn = useCallback(() => {
    if (!authenticated) return;
    const now = Date.now();
    lastWriteRef.current = now;
    setWarningSecondsLeft(null);
    try {
      localStorage.setItem(STORAGE_ACTIVITY_KEY, now.toString());
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }, [authenticated]);

  // Record passive user activity (throttled) — ignored once pre-expiry warning is open
  // so accidental mouse drift does not silently dismiss the security prompt
  const updateActivity = useCallback(() => {
    if (!authenticated) return;
    const now = Date.now();
    if (now - lastWriteRef.current > THROTTLE_MS) {
      lastWriteRef.current = now;
      try {
        localStorage.setItem(STORAGE_ACTIVITY_KEY, now.toString());
      } catch {
        // Ignore storage quota or private-mode errors
      }
    }
  }, [authenticated]);

  // Evaluate inactivity window & countdown
  const evaluateInactivity = useCallback(() => {
    if (!authenticated) {
      setWarningSecondsLeft(null);
      return;
    }

    let storedLastActive = lastWriteRef.current;
    try {
      const raw = localStorage.getItem(STORAGE_ACTIVITY_KEY);
      if (raw) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed > 0) {
          storedLastActive = parsed;
        }
      }
    } catch {
      // Fall back to in-memory timestamp
    }

    const remainingMs = INACTIVITY_TIMEOUT_MS - (Date.now() - storedLastActive);

    if (remainingMs <= 0) {
      void lockSession("inactivity", true);
    } else if (remainingMs <= WARNING_BEFORE_MS) {
      setWarningSecondsLeft(Math.max(1, Math.ceil(remainingMs / 1000)));
    } else {
      setWarningSecondsLeft(null);
    }
  }, [authenticated, lockSession]);

  // Clear lock state automatically when user re-authenticates
  useEffect(() => {
    if (authenticated && sessionExpired) {
      setSessionExpired(false);
      setWarningSecondsLeft(null);
      const now = Date.now();
      lastWriteRef.current = now;
      try {
        localStorage.setItem(STORAGE_ACTIVITY_KEY, now.toString());
        localStorage.removeItem(STORAGE_LOCK_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  }, [authenticated, sessionExpired]);

  // 1. Listen for 401 responses from API calls
  useEffect(() => {
    const handleUnauthorized = (event: Event) => {
      const customEvent = event as CustomEvent<{ status: number }>;
      if (customEvent.detail?.status === 401 && authenticated) {
        void lockSession("unauthorized", true);
      }
    };

    window.addEventListener("api:unauthorized", handleUnauthorized);
    return () => {
      window.removeEventListener("api:unauthorized", handleUnauthorized);
    };
  }, [authenticated, lockSession]);

  // 2. Periodically check token validity with Privy (every 5 minutes)
  useEffect(() => {
    if (!authenticated) return;

    const checkTokenValidity = async () => {
      try {
        if (getAccessTokenRef.current) {
          const token = await getAccessTokenRef.current();
          if (!token) {
            void lockSession("unauthorized", true);
          }
        }
      } catch (error) {
        console.error("[useSessionMonitor] Token check failed:", error);
        void lockSession("unauthorized", true);
      }
    };

    const interval = setInterval(checkTokenValidity, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [authenticated, lockSession]);

  // 3. User inactivity tracking, cross-tab sync & wake-from-sleep check
  useEffect(() => {
    if (!authenticated) return;

    const now = Date.now();
    lastWriteRef.current = now;
    try {
      if (!localStorage.getItem(STORAGE_ACTIVITY_KEY)) {
        localStorage.setItem(STORAGE_ACTIVITY_KEY, now.toString());
      }
    } catch {
      // Ignore storage errors
    }

    const events = ["mousedown", "keydown", "touchstart", "scroll", "click"];
    events.forEach((evt) => window.addEventListener(evt, updateActivity, { passive: true }));

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        evaluateInactivity();
      }
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_LOCK_KEY && e.newValue) {
        void lockSession("inactivity", false);
      } else if (e.key === STORAGE_ACTIVITY_KEY && e.newValue) {
        const parsed = Number(e.newValue);
        if (Number.isFinite(parsed) && parsed > lastWriteRef.current) {
          lastWriteRef.current = parsed;
          setWarningSecondsLeft(null);
        }
      }
    };

    window.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", evaluateInactivity);
    window.addEventListener("storage", handleStorage);

    // Poll every 1s when warning countdown is active, every 15s otherwise
    const tickMs = warningSecondsLeft !== null ? 1_000 : 15_000;
    const interval = setInterval(evaluateInactivity, tickMs);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, updateActivity));
      window.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", evaluateInactivity);
      window.removeEventListener("storage", handleStorage);
      clearInterval(interval);
    };
  }, [authenticated, updateActivity, evaluateInactivity, lockSession, warningSecondsLeft]);

  return {
    sessionExpired,
    setSessionExpired,
    lockReason,
    warningSecondsLeft,
    staySignedIn,
    signOutNow: () => void lockSession("manual", true),
  };
}
