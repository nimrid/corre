import { useState, useEffect, useCallback, useMemo } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import {
  Users,
  DollarSign,
  Shield,
  TrendingUp,
  AlertTriangle,
  Wallet,
  ArrowRightLeft,
  LayoutDashboard,
  LogOut,
  Menu,
  X,
  Briefcase,
  Megaphone,
  Send,
  CheckCircle2,
  Bell,
  BadgeCheck,
  Search,
  Copy,
  Check,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
} from 'recharts';

interface ChartPoint {
  date: string;
  count: number;
  volume?: number;
}

interface AdminStats {
  totalUsers: number;
  newUsers30d: number;
  activeUsers: number;
  standardSavings: number;
  shieldedSavings: number;
  netStockInvestments: number;
  suspiciousFlags: number;
  transactionVolume: number;
  totalWallets: number;
  totalPrivateMarketVolume: number;
  pajCompletedVolumeUsdc: number;
  pajKycVerifiedCount: number;
  pushSubscribersCount: number;
  charts: {
    dailyUsers: ChartPoint[];
    monthlyUsers: ChartPoint[];
    dailyTransactions: ChartPoint[];
    monthlyTransactions: ChartPoint[];
  };
}

interface AdminUserRow {
  id: number;
  privy_user_id: string;
  email: string | null;
  joined_at: string;
  solana_wallet: string | null;
  kyc_verified: boolean;
  push_enabled: boolean;
}

const INITIAL_STATS: AdminStats = {
  totalUsers: 0,
  newUsers30d: 0,
  activeUsers: 0,
  standardSavings: 0,
  shieldedSavings: 0,
  netStockInvestments: 0,
  suspiciousFlags: 0,
  transactionVolume: 0,
  totalWallets: 0,
  totalPrivateMarketVolume: 0,
  pajCompletedVolumeUsdc: 0,
  pajKycVerifiedCount: 0,
  pushSubscribersCount: 0,
  charts: {
    dailyUsers: [],
    monthlyUsers: [],
    dailyTransactions: [],
    monthlyTransactions: [],
  },
};

function getApiBaseUrl(): string {
  return (import.meta.env.VITE_API_URL || 'https://defi-corre.onrender.com').replace(/\/+$/, '');
}

function formatUsd(val: number): string {
  return `$${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function MetricCard({
  title,
  value,
  subtitle,
  icon: Icon,
  tone = 'default',
  loading = false,
}: {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  tone?: 'default' | 'positive' | 'alert';
  loading?: boolean;
}) {
  return (
    <div
      className={`bg-white rounded-2xl border p-5 transition-colors ${
        tone === 'alert'
          ? 'border-[#E5B8B8] bg-[#FFFDFD]'
          : 'border-[#E6E0D6] hover:border-[#D4CBBF]'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className="text-xs font-medium text-[#6B5E55]">{title}</span>
        <div
          className={`h-8 w-8 rounded-full border flex items-center justify-center shrink-0 ${
            tone === 'alert'
              ? 'border-[#F0C8C8] bg-[#FDF2F2] text-[#A83232]'
              : tone === 'positive'
                ? 'border-[#C6DFD3] bg-[#F1F8F4] text-[#1F6F50]'
                : 'border-[#E6E0D6] bg-[#FAF8F5] text-[#402E25]'
          }`}
        >
          <Icon className="w-4 h-4" />
        </div>
      </div>
      <p
        className={`font-mono tabular-nums text-2xl font-semibold tracking-tight ${
          tone === 'alert'
            ? 'text-[#A83232]'
            : tone === 'positive'
              ? 'text-[#1F6F50]'
              : 'text-[#15100E]'
        }`}
      >
        {loading ? '—' : value}
      </p>
      {subtitle && (
        <p className="mt-1 text-[11px] text-[#7A6E65] leading-snug">{subtitle}</p>
      )}
    </div>
  );
}

function Dashboard() {
  const [stats, setStats] = useState<AdminStats>(INITIAL_STATS);
  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [statsRefreshTick, setStatsRefreshTick] = useState(0);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [statsError, setStatsError] = useState('');
  const [usersError, setUsersError] = useState('');
  const [audienceError, setAudienceError] = useState('');
  const [timeframe, setTimeframe] = useState<'daily' | 'monthly'>('daily');
  const [currentView, setCurrentView] = useState<'overview' | 'users' | 'broadcast'>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [audience, setAudience] = useState<{
    totalUsers: number;
    pushSubscribers: number;
    emailableUsers: number;
  } | null>(null);
  const [promoTitle, setPromoTitle] = useState('');
  const [promoBody, setPromoBody] = useState('');
  const [promoActionUrl, setPromoActionUrl] = useState('/send/bank/africa');
  const [promoCampaignId, setPromoCampaignId] = useState(
    () => `promo-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 6)}`,
  );
  const [promoChannels, setPromoChannels] = useState({
    inApp: true,
    push: true,
    email: false,
  });
  const [promoTestRecipient, setPromoTestRecipient] = useState('');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [broadcastError, setBroadcastError] = useState('');
  const [broadcastResult, setBroadcastResult] = useState<{
    campaignId: string;
    targetUsers: number;
    inAppSaved: number;
    pushDelivered: number;
    emailsSent: number;
    emailsFailed?: number;
    skippedDuplicates: number;
    wasTest: boolean;
  } | null>(null);

  const [adminKey, setAdminKey] = useState<string>(() => {
    try {
      return sessionStorage.getItem('corre_admin_key') || '';
    } catch {
      return '';
    }
  });
  const [keyInput, setKeyInput] = useState('');
  const [authError, setAuthError] = useState('');

  const handleSignOut = useCallback((message?: string) => {
    try {
      sessionStorage.removeItem('corre_admin_key');
    } catch {
      // Ignore storage errors
    }
    setAdminKey('');
    setStats(INITIAL_STATS);
    setUsersList([]);
    setUsersLoaded(false);
    setAudience(null);
    setBroadcastResult(null);
    setBroadcastError('');
    setStatsError('');
    setUsersError('');
    setAudienceError('');
    setSidebarOpen(false);
    setAuthError(message || '');
  }, []);

  useEffect(() => {
    if (!adminKey) {
      return;
    }
    let cancelled = false;
    const loadStats = async () => {
      try {
        const res = await fetch(`${getApiBaseUrl()}/admin/stats`, {
          headers: { 'x-admin-key': adminKey },
        });
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          handleSignOut('Invalid or expired admin key. Please try again.');
          return;
        }
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok || !data || data.error || !data.charts) {
          setStatsError(data?.error || `Failed to load stats (HTTP ${res.status}).`);
          return;
        }
        setStatsError('');
        setStats({
          ...INITIAL_STATS,
          ...data,
          charts: {
            dailyUsers: Array.isArray(data.charts.dailyUsers) ? data.charts.dailyUsers : [],
            monthlyUsers: Array.isArray(data.charts.monthlyUsers) ? data.charts.monthlyUsers : [],
            dailyTransactions: Array.isArray(data.charts.dailyTransactions) ? data.charts.dailyTransactions : [],
            monthlyTransactions: Array.isArray(data.charts.monthlyTransactions) ? data.charts.monthlyTransactions : [],
          },
        });
      } catch {
        if (!cancelled) {
          setStatsError('Network error while loading dashboard stats.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };
    void loadStats();
    return () => {
      cancelled = true;
    };
  }, [adminKey, statsRefreshTick, handleSignOut]);

  useEffect(() => {
    if (!adminKey) return;
    if (currentView === 'users' && !usersLoaded) {
      const fetchUsers = async () => {
        setLoadingUsers(true);
        setUsersError('');
        try {
          const res = await fetch(`${getApiBaseUrl()}/admin/users`, {
            headers: { 'x-admin-key': adminKey },
          });
          if (res.status === 401 || res.status === 403) {
            handleSignOut('Session unauthorized. Please re-enter admin key.');
            return;
          }
          const data = await res.json().catch(() => null);
          if (!res.ok || !Array.isArray(data)) {
            setUsersError(data?.error || `Failed to load users (HTTP ${res.status}).`);
            return;
          }
          setUsersList(data);
          setUsersLoaded(true);
        } catch {
          setUsersError('Network error while loading users.');
        } finally {
          setLoadingUsers(false);
        }
      };
      void fetchUsers();
    }

    if (currentView === 'broadcast') {
      const fetchAudience = async () => {
        setAudienceError('');
        try {
          const res = await fetch(`${getApiBaseUrl()}/admin/notifications/audience`, {
            headers: { 'x-admin-key': adminKey },
          });
          if (res.status === 401 || res.status === 403) {
            handleSignOut('Session unauthorized. Please re-enter admin key.');
            return;
          }
          const data = await res.json().catch(() => null);
          if (!res.ok || !data || typeof data.totalUsers !== 'number') {
            setAudienceError(data?.error || `Failed to load audience reach (HTTP ${res.status}).`);
            return;
          }
          setAudience(data);
        } catch {
          setAudienceError('Network error while loading audience reach.');
        }
      };
      void fetchAudience();
    }
  }, [currentView, adminKey, usersLoaded, handleSignOut]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return usersList;
    return usersList.filter(
      (u) =>
        (u.email || '').toLowerCase().includes(q) ||
        (u.privy_user_id || '').toLowerCase().includes(q) ||
        (u.solana_wallet || '').toLowerCase().includes(q),
    );
  }, [usersList, userSearch]);

  const copyValue = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedId(val);
      setTimeout(() => setCopiedId((prev) => (prev === val ? null : prev)), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const triggerBroadcast = async (isTest: boolean) => {
    setBroadcastError('');
    setBroadcastResult(null);

    if (!promoTitle.trim() || !promoBody.trim()) {
      setBroadcastError('Please enter both a title and a message.');
      return;
    }
    if (isTest && !promoTestRecipient.trim()) {
      setBroadcastError('Enter an email or Privy user ID in "Test recipient" first.');
      return;
    }
    if (!isTest) {
      const confirmed = window.confirm(
        `Broadcast "${promoTitle.trim()}" to all ${audience?.totalUsers ?? ''} users?`,
      );
      if (!confirmed) return;
    }

    setSendingBroadcast(true);
    try {
      const res = await fetch(`${getApiBaseUrl()}/admin/notifications/broadcast`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-key': adminKey,
        },
        body: JSON.stringify({
          title: promoTitle.trim(),
          body: promoBody.trim(),
          actionUrl: promoActionUrl.trim() || '/home',
          campaignId: isTest
            ? `${promoCampaignId.trim().slice(0, 55)}-test-${Date.now()}`
            : promoCampaignId.trim(),
          channels: promoChannels,
          ...(isTest ? { testRecipient: promoTestRecipient.trim() } : {}),
        }),
      });
      if (res.status === 401 || res.status === 403) {
        handleSignOut('Session unauthorized. Please re-enter admin key.');
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBroadcastError(data.error || 'Broadcast failed.');
        return;
      }
      setBroadcastResult({ ...data, wasTest: isTest });
      if (!isTest) {
        setPromoCampaignId(
          `promo-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 6)}`,
        );
      }
    } catch (err: unknown) {
      setBroadcastError(err instanceof Error ? err.message : 'Network error while sending broadcast.');
    } finally {
      setSendingBroadcast(false);
    }
  };

  if (!adminKey) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF8F5] px-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = keyInput.trim();
            if (!trimmed) return;
            try {
              sessionStorage.setItem('corre_admin_key', trimmed);
            } catch {
              // Ignore storage errors
            }
            setAdminKey(trimmed);
            setKeyInput('');
          }}
          className="w-full max-w-sm rounded-2xl border border-[#E6E0D6] bg-white p-8 shadow-sm space-y-5"
        >
          <div className="flex items-center gap-2.5">
            <img src="/corre_logo.png" alt="Corre" className="h-7 w-7 rounded-md object-contain" />
            <span className="font-serif text-2xl text-[#15100E] leading-none">Corre</span>
            <span className="text-[10px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#F3EFE8] text-[#6B5E55] border border-[#E6E0D6]">
              Admin
            </span>
          </div>
          <div className="space-y-1">
            <h1 className="font-serif text-3xl font-normal text-[#15100E] tracking-tight">
              Operations Console
            </h1>
            <p className="text-sm text-[#6B5E55]">
              Enter your admin access key to view live platform telemetry and manage broadcasts.
            </p>
          </div>
          {authError && (
            <p className="text-xs text-[#A83232] bg-[#FDF2F2] border border-[#F0C8C8] rounded-xl px-3.5 py-2.5">
              {authError}
            </p>
          )}
          <input
            type="password"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="Admin API key"
            autoFocus
            className="w-full rounded-xl border border-[#E2DBD0] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#15100E] placeholder:text-[#8E8278] focus:outline-none focus:ring-2 focus:ring-[#402E25]/20 focus:border-[#402E25]"
          />
          <button
            type="submit"
            className="w-full rounded-full bg-[#402E25] text-[#FAF8F5] py-2.5 text-sm font-medium hover:bg-[#2F211B] transition-colors"
          >
            Unlock Console
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-[#FAF8F5] text-[#15100E] overflow-hidden">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-[#15100E]/35 z-30 lg:hidden backdrop-blur-xs"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Bone White Editorial Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 w-64 bg-[#FAF8F5] border-r border-[#E6E0D6] flex flex-col z-40 transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 flex items-center justify-between px-5 border-b border-[#E6E0D6] shrink-0">
          <div className="flex items-center gap-2.5">
            <img src="/corre_logo.png" alt="Corre" className="h-7 w-7 rounded-md object-contain" />
            <span className="font-serif text-2xl font-normal tracking-tight text-[#15100E] leading-none">
              Corre
            </span>
            <span className="text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[#F2ECE3] text-[#6B5E55] border border-[#E6E0D6]">
              Admin
            </span>
          </div>
          <button
            type="button"
            aria-label="Close sidebar"
            className="lg:hidden p-1.5 text-[#6B5E55] hover:text-[#15100E]"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 py-4 px-3 space-y-1">
          {(
            [
              { id: 'overview', label: 'Overview', icon: LayoutDashboard },
              { id: 'users', label: 'Users', icon: Users },
              { id: 'broadcast', label: 'Broadcasts', icon: Megaphone },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = currentView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setCurrentView(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-colors ${
                  active
                    ? 'bg-white border border-[#E6E0D6] text-[#15100E] font-semibold shadow-2xs'
                    : 'border border-transparent text-[#6B5E55] hover:text-[#15100E] hover:bg-[#F3EFE8]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E6E0D6]">
          <button
            type="button"
            onClick={() => handleSignOut()}
            className="flex items-center gap-2.5 px-3 py-2.5 w-full rounded-xl text-sm font-medium text-[#8C3B3B] hover:bg-[#FDF2F2] transition-colors text-left"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden w-full">
        {/* Top Utility Header */}
        <header className="h-16 bg-[#FAF8F5]/90 backdrop-blur-sm border-b border-[#E6E0D6] px-4 lg:px-8 flex items-center justify-between shrink-0 sticky top-0 z-10">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open sidebar"
              className="lg:hidden p-1.5 -ml-1 text-[#6B5E55] hover:text-[#15100E]"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-[#15100E]">
              {currentView === 'overview' && 'Platform Overview'}
              {currentView === 'users' && 'User Directory'}
              {currentView === 'broadcast' && 'Broadcast Announcements'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            {currentView === 'overview' && (
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setStatsError('');
                  setStatsRefreshTick((n) => n + 1);
                }}
                disabled={loading}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[#E6E0D6] bg-white text-xs font-medium text-[#402E25] hover:bg-[#F3EFE8] transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            )}
            <div className="flex items-center gap-2.5 pl-2">
              <div className="h-8 w-8 rounded-full bg-[#402E25] text-[#FAF8F5] flex items-center justify-center text-xs font-semibold">
                C
              </div>
              <div className="hidden sm:flex flex-col">
                <span className="text-xs font-semibold text-[#15100E] leading-tight">Corre Ops</span>
                <span className="text-[11px] text-[#7A6E65]">admin@corre.bond</span>
              </div>
            </div>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 custom-scrollbar">
          <div className="max-w-6xl mx-auto space-y-6">
            {currentView === 'overview' && (
              <>
                <div>
                  <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-[#15100E]">
                    Platform Overview
                  </h1>
                  <p className="text-sm text-[#6B5E55] mt-1">
                    Live user adoption, gross USDC volume, savings ledger flows, and operational readiness.
                  </p>
                </div>

                {statsError && (
                  <div className="rounded-xl bg-[#FDF2F2] border border-[#F0C8C8] px-4 py-3 text-sm text-[#A83232]">
                    {statsError}
                  </div>
                )}

                {/* Primary Metrics (Top 4) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <MetricCard
                    loading={loading}
                    title="Total Users"
                    value={stats.totalUsers.toLocaleString()}
                    subtitle={`+${stats.newUsers30d.toLocaleString()} new in last 30d`}
                    icon={Users}
                  />
                  <MetricCard
                    loading={loading}
                    title="Active Users (30d)"
                    value={stats.activeUsers.toLocaleString()}
                    subtitle="Users who transacted, saved, or invested"
                    icon={LayoutDashboard}
                    tone="positive"
                  />
                  <MetricCard
                    loading={loading}
                    title="Gross USDC Volume"
                    value={formatUsd(stats.transactionVolume)}
                    subtitle="Transfers, stocks, savings & settled PAJ ramps"
                    icon={ArrowRightLeft}
                  />
                  <MetricCard
                    loading={loading}
                    title="Net Stock Principal"
                    value={formatUsd(stats.netStockInvestments)}
                    subtitle="US stock buys minus sells"
                    icon={TrendingUp}
                  />
                </div>

                {/* Secondary Operational Metrics (6 balanced cards) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <MetricCard
                    loading={loading}
                    title="Net Standard Savings"
                    value={formatUsd(stats.standardSavings)}
                    subtitle="Principal ledger estimate (excl. live yield)"
                    icon={DollarSign}
                  />
                  <MetricCard
                    loading={loading}
                    title="Net Shielded Savings"
                    value={formatUsd(stats.shieldedSavings)}
                    subtitle="Principal ledger estimate (excl. live yield)"
                    icon={Shield}
                  />
                  <MetricCard
                    loading={loading}
                    title="PAJ Ramp Settled"
                    value={formatUsd(stats.pajCompletedVolumeUsdc)}
                    subtitle={`${stats.pajKycVerifiedCount.toLocaleString()} users PAJ KYC verified`}
                    icon={BadgeCheck}
                  />
                  <MetricCard
                    loading={loading}
                    title="Private Market Confirmed"
                    value={`₦${stats.totalPrivateMarketVolume.toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
                    subtitle="Confirmed private-market commitments"
                    icon={Briefcase}
                  />
                  <MetricCard
                    loading={loading}
                    title="Push Subscribers & Wallets"
                    value={stats.pushSubscribersCount.toLocaleString()}
                    subtitle={`${stats.totalWallets.toLocaleString()} total wallets synced`}
                    icon={Bell}
                  />
                  <MetricCard
                    loading={loading}
                    title="Suspicious Flags"
                    value={stats.suspiciousFlags.toLocaleString()}
                    subtitle="Gas sponsorship anomaly detections"
                    icon={AlertTriangle}
                    tone={stats.suspiciousFlags > 0 ? 'alert' : 'default'}
                  />
                </div>

                {/* Charts */}
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                  {/* User Signups */}
                  <div className="bg-white rounded-2xl border border-[#E6E0D6] p-6">
                    <div className="flex items-center justify-between mb-6">
                      <div>
                        <h2 className="font-serif text-xl font-normal text-[#15100E]">User Signups</h2>
                        <p className="text-xs text-[#7A6E65]">New accounts over time</p>
                      </div>
                      <div className="bg-[#FAF8F5] rounded-full p-0.5 flex border border-[#E6E0D6]">
                        {(['daily', 'monthly'] as const).map((tf) => (
                          <button
                            key={tf}
                            type="button"
                            onClick={() => setTimeframe(tf)}
                            className={`px-3 py-1 text-xs font-medium rounded-full capitalize transition-colors ${
                              timeframe === tf
                                ? 'bg-[#402E25] text-[#FAF8F5]'
                                : 'text-[#6B5E55] hover:text-[#15100E]'
                            }`}
                          >
                            {tf}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="h-72">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={timeframe === 'daily' ? stats.charts.dailyUsers : stats.charts.monthlyUsers}
                          margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="correUsersFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#402E25" stopOpacity={0.18} />
                              <stop offset="95%" stopColor="#402E25" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFEAE2" />
                          <XAxis
                            dataKey="date"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: '#8E8278', fontSize: 11 }}
                            dy={8}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: '#8E8278', fontSize: 11 }}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#15100E',
                              border: 'none',
                              borderRadius: '10px',
                              color: '#FAF8F5',
                              fontSize: '12px',
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey="count"
                            name="Signups"
                            stroke="#402E25"
                            strokeWidth={2}
                            fillOpacity={1}
                            fill="url(#correUsersFill)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Activity Volume */}
                  <div className="bg-white rounded-2xl border border-[#E6E0D6] p-6">
                    <div className="flex items-center justify-between mb-6">
                      <div>
                        <h2 className="font-serif text-xl font-normal text-[#15100E]">Activity Volume</h2>
                        <p className="text-xs text-[#7A6E65]">Transfers, savings &amp; stock trades (USDC)</p>
                      </div>
                      <span className="text-xs font-medium text-[#6B5E55] bg-[#FAF8F5] border border-[#E6E0D6] px-2.5 py-1 rounded-full capitalize">
                        {timeframe}
                      </span>
                    </div>
                    <div className="h-72">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={
                            timeframe === 'daily'
                              ? stats.charts.dailyTransactions
                              : stats.charts.monthlyTransactions
                          }
                          margin={{ top: 10, right: 10, left: -12, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFEAE2" />
                          <XAxis
                            dataKey="date"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: '#8E8278', fontSize: 11 }}
                            dy={8}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: '#8E8278', fontSize: 11 }}
                            tickFormatter={(val) => `$${val}`}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#15100E',
                              border: 'none',
                              borderRadius: '10px',
                              color: '#FAF8F5',
                              fontSize: '12px',
                            }}
                            formatter={(val: unknown) => [formatUsd(Number(val) || 0), 'Volume']}
                          />
                          <Bar
                            dataKey="volume"
                            name="Volume"
                            fill="#957A6B"
                            radius={[6, 6, 0, 0]}
                            maxBarSize={36}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              </>
            )}

            {currentView === 'users' && (
              <>
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-[#15100E]">
                      User Directory
                    </h1>
                    <p className="text-sm text-[#6B5E55] mt-1">
                      Latest {usersList.length.toLocaleString()} accounts with Solana wallet, KYC, and push status.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-72">
                    <Search className="w-4 h-4 text-[#8E8278] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Filter by email, wallet, or Privy ID..."
                      className="w-full rounded-full border border-[#E2DBD0] bg-white pl-9 pr-4 py-2 text-xs text-[#15100E] placeholder:text-[#8E8278] focus:outline-none focus:ring-2 focus:ring-[#402E25]/15 focus:border-[#402E25]"
                    />
                  </div>
                </div>

                {usersError && (
                  <div className="rounded-xl bg-[#FDF2F2] border border-[#F0C8C8] px-4 py-3 text-sm text-[#A83232]">
                    {usersError}
                  </div>
                )}

                <div className="bg-white rounded-2xl border border-[#E6E0D6] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#FAF8F5] border-b border-[#E6E0D6] text-[11px] font-semibold text-[#6B5E55] uppercase tracking-wider">
                          <th className="px-5 py-3.5">User</th>
                          <th className="px-5 py-3.5">Solana Wallet</th>
                          <th className="px-5 py-3.5">Status</th>
                          <th className="px-5 py-3.5">Joined</th>
                          <th className="px-5 py-3.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFEAE2] text-sm">
                        {loadingUsers ? (
                          <tr>
                            <td colSpan={5} className="px-6 py-12 text-center text-[#8E8278]">
                              Loading users...
                            </td>
                          </tr>
                        ) : filteredUsers.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-6 py-12 text-center text-[#8E8278]">
                              No matching users found.
                            </td>
                          </tr>
                        ) : (
                          filteredUsers.map((user) => (
                            <tr key={user.id} className="hover:bg-[#FAF8F5]/70 transition-colors">
                              <td className="px-5 py-3.5">
                                <p className="font-medium text-[#15100E]">{user.email || 'No email'}</p>
                                <p className="text-[11px] font-mono text-[#8E8278] truncate max-w-[220px]">
                                  {user.privy_user_id}
                                </p>
                              </td>
                              <td className="px-5 py-3.5 font-mono text-xs text-[#6B5E55]">
                                {user.solana_wallet ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    <Wallet className="w-3.5 h-3.5 text-[#957A6B]" />
                                    {user.solana_wallet.slice(0, 6)}...{user.solana_wallet.slice(-4)}
                                  </span>
                                ) : (
                                  <span className="text-[#9C9187]">Not synced</span>
                                )}
                              </td>
                              <td className="px-5 py-3.5">
                                <div className="flex flex-wrap gap-1.5">
                                  {user.kyc_verified && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#F1F8F4] text-[#1F6F50] border border-[#C6DFD3]">
                                      <BadgeCheck className="w-3 h-3" />
                                      PAJ KYC
                                    </span>
                                  )}
                                  {user.push_enabled && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#FAF8F5] text-[#402E25] border border-[#E6E0D6]">
                                      <Bell className="w-3 h-3" />
                                      Push On
                                    </span>
                                  )}
                                  {!user.kyc_verified && !user.push_enabled && (
                                    <span className="text-xs text-[#9C9187]">Standard</span>
                                  )}
                                </div>
                              </td>
                              <td className="px-5 py-3.5 text-xs text-[#6B5E55] whitespace-nowrap">
                                {new Date(user.joined_at).toLocaleDateString(undefined, {
                                  year: 'numeric',
                                  month: 'short',
                                  day: 'numeric',
                                })}
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void copyValue(user.privy_user_id)}
                                    title="Copy Privy User ID"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#E6E0D6] text-[11px] font-medium text-[#6B5E55] hover:text-[#15100E] hover:bg-[#FAF8F5]"
                                  >
                                    {copiedId === user.privy_user_id ? (
                                      <>
                                        <Check className="w-3 h-3 text-[#1F6F50]" />
                                        Copied
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" />
                                        ID
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPromoTestRecipient(user.email || user.privy_user_id);
                                      setCurrentView('broadcast');
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#E6E0D6] text-[11px] font-medium text-[#402E25] hover:bg-[#FAF8F5]"
                                  >
                                    <Send className="w-3 h-3" />
                                    Test Alert
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {currentView === 'broadcast' && (
              <div className="space-y-6 max-w-3xl">
                <div>
                  <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-[#15100E]">
                    Broadcast Announcements
                  </h1>
                  <p className="text-sm text-[#6B5E55] mt-1">
                    Send promotions, fee discounts, or product updates across In-App Bell, Phone Push, and Resend Email without touching code.
                  </p>
                </div>

                {audienceError && (
                  <div className="rounded-xl bg-[#FDF2F2] border border-[#F0C8C8] px-4 py-3 text-sm text-[#A83232]">
                    {audienceError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <MetricCard
                    title="In-App Bell Reach"
                    value={audience ? audience.totalUsers.toLocaleString() : '—'}
                    subtitle="All registered accounts"
                    icon={Users}
                  />
                  <MetricCard
                    title="Phone / Browser Push"
                    value={audience ? audience.pushSubscribers.toLocaleString() : '—'}
                    subtitle="Active Web Push subscriptions"
                    icon={Bell}
                    tone="positive"
                  />
                  <MetricCard
                    title="Email Reachable"
                    value={audience ? audience.emailableUsers.toLocaleString() : '—'}
                    subtitle="Via noreply@notification.corre.bond"
                    icon={Send}
                  />
                </div>

                <div className="bg-white rounded-2xl border border-[#E6E0D6] p-6 space-y-5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wider text-[#6B5E55]">
                      Title
                    </label>
                    <input
                      type="text"
                      maxLength={140}
                      value={promoTitle}
                      onChange={(e) => setPromoTitle(e.target.value)}
                      placeholder="e.g. Weekend Offramp Discount — 50% Off Fees"
                      className="w-full rounded-xl border border-[#E2DBD0] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#15100E] placeholder:text-[#8E8278] focus:outline-none focus:ring-2 focus:ring-[#402E25]/15 focus:border-[#402E25]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wider text-[#6B5E55]">
                      Message
                    </label>
                    <textarea
                      rows={4}
                      maxLength={1000}
                      value={promoBody}
                      onChange={(e) => setPromoBody(e.target.value)}
                      placeholder="Cash out USD to your Nigerian bank account with reduced fees until Sunday midnight."
                      className="w-full rounded-xl border border-[#E2DBD0] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#15100E] placeholder:text-[#8E8278] focus:outline-none focus:ring-2 focus:ring-[#402E25]/15 focus:border-[#402E25]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold uppercase tracking-wider text-[#6B5E55]">
                        Destination Page
                      </label>
                      <select
                        value={promoActionUrl}
                        onChange={(e) => setPromoActionUrl(e.target.value)}
                        className="w-full rounded-xl border border-[#E2DBD0] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#15100E] focus:outline-none focus:ring-2 focus:ring-[#402E25]/15 focus:border-[#402E25]"
                      >
                        <option value="/send/bank/africa">Send to Bank (Offramp)</option>
                        <option value="/buy-usdc/naira">Buy USDC with Naira (Onramp)</option>
                        <option value="/save">Save &amp; Earn</option>
                        <option value="/invest/us-stocks">US Stocks</option>
                        <option value="/invest/private-market">Private Markets</option>
                        <option value="/referrals">Referrals</option>
                        <option value="/home">Home Portfolio</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold uppercase tracking-wider text-[#6B5E55]">
                        Campaign ID (Deduplication)
                      </label>
                      <input
                        type="text"
                        value={promoCampaignId}
                        onChange={(e) => setPromoCampaignId(e.target.value)}
                        className="w-full rounded-xl border border-[#E2DBD0] bg-[#FAF8F5] px-3.5 py-2.5 text-sm font-mono text-[#402E25] focus:outline-none focus:ring-2 focus:ring-[#402E25]/15 focus:border-[#402E25]"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-semibold uppercase tracking-wider text-[#6B5E55]">
                      Delivery Channels
                    </label>
                    <div className="flex flex-wrap gap-4">
                      <label className="inline-flex items-center gap-2 text-sm text-[#15100E] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={promoChannels.inApp}
                          onChange={(e) =>
                            setPromoChannels((c) => ({ ...c, inApp: e.target.checked }))
                          }
                          className="accent-[#402E25] rounded"
                        />
                        In-App Alerts Bell
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm text-[#15100E] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={promoChannels.push}
                          onChange={(e) =>
                            setPromoChannels((c) => ({ ...c, push: e.target.checked }))
                          }
                          className="accent-[#402E25] rounded"
                        />
                        Phone / Browser Push
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm text-[#15100E] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={promoChannels.email}
                          onChange={(e) =>
                            setPromoChannels((c) => ({ ...c, email: e.target.checked }))
                          }
                          className="accent-[#402E25] rounded"
                        />
                        Email (Resend)
                      </label>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#EFEAE2] space-y-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wider text-[#6B5E55]">
                      Test Recipient (Optional — Email or Privy User ID)
                    </label>
                    <input
                      type="text"
                      value={promoTestRecipient}
                      onChange={(e) => setPromoTestRecipient(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full rounded-xl border border-[#E2DBD0] bg-[#FAF8F5] px-3.5 py-2 text-sm text-[#15100E] placeholder:text-[#8E8278] focus:outline-none focus:ring-2 focus:ring-[#402E25]/15 focus:border-[#402E25]"
                    />
                  </div>

                  {broadcastError && (
                    <div className="rounded-xl bg-[#FDF2F2] border border-[#F0C8C8] px-4 py-3 text-sm text-[#A83232]">
                      {broadcastError}
                    </div>
                  )}

                  {broadcastResult && (
                    <div className="rounded-xl bg-[#F1F8F4] border border-[#C6DFD3] px-4 py-3 text-sm text-[#1F6F50] flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                      <div>
                        <p className="font-semibold">
                          {broadcastResult.wasTest ? 'Test notification sent' : 'Broadcast complete'}
                        </p>
                        <p className="text-xs mt-0.5">
                          Targeted {broadcastResult.targetUsers} user(s) — {broadcastResult.inAppSaved} in-app,{' '}
                          {broadcastResult.pushDelivered} push, {broadcastResult.emailsSent} email(s)
                          {broadcastResult.emailsFailed ? `, ${broadcastResult.emailsFailed} email failed` : ''}
                          {broadcastResult.skippedDuplicates > 0
                            ? `, ${broadcastResult.skippedDuplicates} duplicate(s) skipped`
                            : ''}
                          .
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      disabled={sendingBroadcast}
                      onClick={() => void triggerBroadcast(true)}
                      className="px-4 py-2.5 rounded-full border border-[#D4CBBF] bg-white text-sm font-medium text-[#402E25] hover:bg-[#FAF8F5] disabled:opacity-50 transition-colors"
                    >
                      Send Test to Me
                    </button>
                    <button
                      type="button"
                      disabled={sendingBroadcast}
                      onClick={() => void triggerBroadcast(false)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#402E25] text-[#FAF8F5] text-sm font-medium hover:bg-[#2F211B] disabled:opacity-50 transition-colors"
                    >
                      <Send className="w-4 h-4" />
                      {sendingBroadcast ? 'Sending...' : 'Broadcast to All Users'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}

export default App;
