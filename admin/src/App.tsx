import { useState, useEffect, useCallback } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { 
  Users, DollarSign, Shield, TrendingUp, AlertTriangle, 
  Wallet, ArrowRightLeft, LayoutDashboard, 
  LogOut, Menu, X, Briefcase, Megaphone, Send, CheckCircle2
} from 'lucide-react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, 
  ResponsiveContainer, AreaChart, Area 
} from 'recharts';

const INITIAL_STATS = {
  totalUsers: 0,
  activeUsers: 0,
  standardSavings: 0,
  shieldedSavings: 0,
  netStockInvestments: 0,
  suspiciousFlags: 0,
  transactionVolume: 0,
  totalWallets: 0,
  totalPrivateMarketVolume: 0,
  charts: {
    dailyUsers: [] as any[],
    monthlyUsers: [] as any[],
    dailyTransactions: [] as any[],
    monthlyTransactions: [] as any[]
  }
};

function getApiBaseUrl(): string {
  return (import.meta.env.VITE_API_URL || 'https://defi-corre.onrender.com').replace(/\/+$/, '');
}

function MetricCard({ title, value, icon: Icon, color, trend, alert = false, loading = false }: any) {
  const colorMap: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    indigo: 'bg-indigo-50 text-indigo-600',
    sky: 'bg-sky-50 text-sky-600',
    purple: 'bg-purple-50 text-purple-600',
    orange: 'bg-orange-50 text-orange-600',
    rose: 'bg-rose-50 text-rose-600',
  };

  return (
    <div className={`bg-white rounded-2xl border ${alert ? 'border-rose-200' : 'border-slate-200'} shadow-[0_2px_10px_-3px_rgba(6,81,237,0.05)] p-6 hover:shadow-[0_8px_30px_rgb(0,0,0,0.08)] hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group`}>
      <div className={`absolute -right-6 -top-6 w-24 h-24 rounded-full opacity-10 transition-transform group-hover:scale-150 duration-700 ease-out ${colorMap[color]}`}></div>
      <div className="flex justify-between items-start mb-4 relative z-10">
        <div className={`p-3 rounded-xl ${colorMap[color]}`}>
          <Icon className="w-6 h-6" />
        </div>
        {trend && (
          <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-full shadow-sm border border-emerald-100/50">{trend}</span>
        )}
      </div>
      <div className="relative z-10">
        <h3 className="text-slate-500 font-medium text-sm mb-1">{title}</h3>
        <p className={`text-3xl font-bold tracking-tight ${alert ? 'text-rose-600' : 'text-slate-800'}`}>
          {loading ? '...' : value}
        </p>
      </div>
    </div>
  );
}

function Dashboard() {
  const [stats, setStats] = useState(INITIAL_STATS);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [statsError, setStatsError] = useState('');
  const [usersError, setUsersError] = useState('');
  const [audienceError, setAudienceError] = useState('');
  const [timeframe, setTimeframe] = useState<'daily' | 'monthly'>('daily');
  const [currentView, setCurrentView] = useState<'overview' | 'users' | 'broadcast'>('overview');
  const [audience, setAudience] = useState<{ totalUsers: number; pushSubscribers: number; emailableUsers: number } | null>(null);
  const [promoTitle, setPromoTitle] = useState('');
  const [promoBody, setPromoBody] = useState('');
  const [promoActionUrl, setPromoActionUrl] = useState('/send/bank/africa');
  const [promoCampaignId, setPromoCampaignId] = useState(() => `promo-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 6)}`);
  const [promoChannels, setPromoChannels] = useState({ inApp: true, push: true, email: false });
  const [promoTestRecipient, setPromoTestRecipient] = useState('');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [broadcastError, setBroadcastError] = useState('');
  const [broadcastResult, setBroadcastResult] = useState<{
    campaignId: string;
    targetUsers: number;
    inAppSaved: number;
    pushDelivered: number;
    emailsSent: number;
    skippedDuplicates: number;
    wasTest: boolean;
  } | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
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
      setLoading(false);
      return;
    }
    const fetchStats = async () => {
      setLoading(true);
      setAuthError('');
      setStatsError('');
      try {
        const apiUrl = getApiBaseUrl();
        const res = await fetch(`${apiUrl}/admin/stats`, {
          headers: { 'x-admin-key': adminKey },
        });
        if (res.status === 401 || res.status === 403) {
          handleSignOut('Invalid admin key. Please try again.');
          return;
        }
        const data = await res.json().catch(() => null);
        if (!res.ok || !data || data.error || !data.charts) {
          setStatsError(data?.error || 'Failed to load dashboard metrics. Please try again.');
          return;
        }
        setStats(data);
      } catch (err) {
        console.error("Failed to fetch admin stats:", err);
        setStatsError('Network error while loading dashboard metrics.');
      } finally {
        setLoading(false);
      }
    };
    fetchStats();
  }, [adminKey, handleSignOut]);

  useEffect(() => {
    if (!adminKey) return;
    if (currentView === 'users' && !usersLoaded) {
      const fetchUsers = async () => {
        setLoadingUsers(true);
        setUsersError('');
        try {
          const apiUrl = getApiBaseUrl();
          const res = await fetch(`${apiUrl}/admin/users`, {
            headers: { 'x-admin-key': adminKey },
          });
          if (res.status === 401 || res.status === 403) {
            handleSignOut('Session unauthorized. Please re-enter admin key.');
            return;
          }
          const data = await res.json().catch(() => null);
          if (!res.ok || !Array.isArray(data)) {
            setUsersError(data?.error || 'Failed to load users list. Please try again.');
            return;
          }
          setUsersList(data);
          setUsersLoaded(true);
        } catch (err) {
          console.error("Failed to fetch users:", err);
          setUsersError('Network error while loading users.');
        } finally {
          setLoadingUsers(false);
        }
      };
      fetchUsers();
    }
    if (currentView === 'broadcast') {
      const fetchAudience = async () => {
        setAudienceError('');
        try {
          const apiUrl = getApiBaseUrl();
          const res = await fetch(`${apiUrl}/admin/notifications/audience`, {
            headers: { 'x-admin-key': adminKey },
          });
          if (res.status === 401 || res.status === 403) {
            handleSignOut('Session unauthorized. Please re-enter admin key.');
            return;
          }
          const data = await res.json().catch(() => null);
          if (!res.ok || !data) {
            setAudienceError(data?.error || 'Failed to load audience reach.');
            return;
          }
          setAudience(data);
        } catch (err) {
          console.error("Failed to fetch notification audience:", err);
          setAudienceError('Network error while loading audience reach.');
        }
      };
      fetchAudience();
    }
  }, [currentView, adminKey, usersLoaded, handleSignOut]);

  const triggerBroadcast = async (isTest: boolean) => {
    setBroadcastError('');
    setBroadcastResult(null);

    if (!promoTitle.trim() || !promoBody.trim()) {
      setBroadcastError('Please enter both a title and a message.');
      return;
    }
    if (isTest && !promoTestRecipient.trim()) {
      setBroadcastError('Enter your email or Privy user ID in "Test recipient" first.');
      return;
    }
    if (!isTest) {
      const confirmed = window.confirm(
        `Broadcast "${promoTitle.trim()}" to all ${audience?.totalUsers ?? ''} users?`
      );
      if (!confirmed) return;
    }

    setSendingBroadcast(true);
    try {
      const apiUrl = getApiBaseUrl();
      const res = await fetch(`${apiUrl}/admin/notifications/broadcast`, {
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
        setPromoCampaignId(`promo-${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 6)}`);
      }
    } catch (err: any) {
      setBroadcastError(err?.message || 'Network error while sending broadcast.');
    } finally {
      setSendingBroadcast(false);
    }
  };

  if (!adminKey) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] px-4 font-sans">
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
          className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm space-y-5"
        >
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">
              Corre Admin
            </p>
            <h1 className="text-2xl font-semibold text-slate-900">Sign in</h1>
            <p className="text-sm text-slate-500">
              Enter your admin access key for this browser session.
            </p>
          </div>
          {authError && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {authError}
            </p>
          )}
          <input
            type="password"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="Admin API key"
            autoComplete="current-password"
            className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
          />
          <button
            type="submit"
            className="w-full rounded-full bg-slate-900 text-white py-2.5 text-sm font-medium hover:bg-slate-800 transition-colors"
          >
            Unlock Dashboard
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-[#F8FAFC] overflow-hidden font-sans">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/50 z-30 lg:hidden backdrop-blur-sm"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`fixed lg:static inset-y-0 left-0 w-72 bg-[#0B1120] text-slate-300 flex flex-col shadow-2xl z-40 transition-transform duration-300 ease-in-out ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}>
        <div className="h-16 lg:h-20 flex items-center justify-between px-6 lg:px-8 border-b border-white/5">
          <div className="flex items-center">
            <img src="/corre_logo.png" alt="Corre Logo" className="h-8 w-auto mr-3 brightness-200" />
            <h1 className="text-xl font-bold text-white tracking-tight">Corre Admin</h1>
          </div>
          <button className="lg:hidden p-2 text-slate-400 hover:text-white" onClick={() => setSidebarOpen(false)}>
            <X className="w-6 h-6" />
          </button>
        </div>
        <nav className="flex-1 py-8 px-4 space-y-2">
          <button 
            onClick={() => { setCurrentView('overview'); setSidebarOpen(false); }}
            className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl transition-all ${currentView === 'overview' ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/10' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}
          >
            <LayoutDashboard className="w-5 h-5" />
            <span className="font-semibold">Overview</span>
          </button>
          <button 
            onClick={() => { setCurrentView('users'); setSidebarOpen(false); }}
            className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl transition-all ${currentView === 'users' ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/10' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}
          >
            <Users className="w-5 h-5" />
            <span className="font-medium">User Management</span>
          </button>
          <button 
            onClick={() => { setCurrentView('broadcast'); setSidebarOpen(false); }}
            className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl transition-all ${currentView === 'broadcast' ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/10' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}
          >
            <Megaphone className="w-5 h-5" />
            <span className="font-medium">Broadcasts</span>
          </button>
        </nav>
        <div className="p-4 border-t border-white/5 bg-white/[0.02]">
          <button
            type="button"
            onClick={() => handleSignOut()}
            className="flex items-center gap-3 px-4 py-3.5 w-full hover:bg-rose-500/10 text-rose-400 rounded-xl transition-all text-left"
          >
            <LogOut className="w-5 h-5" />
            <span className="font-medium">Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden w-full relative">
        {/* Top Header */}
        <header className="h-16 lg:h-20 bg-white/80 backdrop-blur-md border-b border-slate-200/80 px-4 lg:px-8 flex items-center justify-between z-10 sticky top-0">
          <div className="flex items-center gap-4">
            <button 
              className="lg:hidden p-2 -ml-2 text-slate-500 hover:text-slate-800"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="w-6 h-6" />
            </button>
            <span className="text-sm font-semibold text-slate-600 hidden sm:inline">
              {currentView === 'overview' && 'Dashboard Overview'}
              {currentView === 'users' && 'User Management'}
              {currentView === 'broadcast' && 'Broadcast Announcement'}
            </span>
          </div>
          <div className="flex items-center gap-4 lg:gap-6">
            <div className="flex items-center gap-3 pl-4 lg:pl-6">
              <div className="w-8 h-8 lg:w-10 lg:h-10 rounded-full bg-gradient-to-tr from-indigo-600 to-purple-600 flex items-center justify-center text-white font-bold shadow-md ring-2 ring-indigo-50">
                A
              </div>
              <div className="hidden sm:flex flex-col">
                <span className="text-sm font-bold text-slate-800 leading-tight">Admin User</span>
                <span className="text-xs text-slate-500 font-medium">admin@corre.bond</span>
              </div>
            </div>
          </div>
        </header>

        {/* Scrollable Dashboard Area */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-10 custom-scrollbar">
          <div className="max-w-[1600px] mx-auto space-y-6 lg:space-y-8">
            
            {currentView === 'overview' && (
              <>
                {/* Page Title & Actions */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-2xl lg:text-3xl font-bold text-slate-800 tracking-tight">Dashboard Overview</h2>
                    <p className="text-slate-500 mt-1 text-sm font-medium">Welcome back. Here's what's happening across Corre today.</p>
                  </div>
                </div>

                {statsError && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
                    {statsError}
                  </div>
                )}

                {/* Primary Metrics (Top 4) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-6">
                  <MetricCard 
                    loading={loading}
                    title="Total Users" 
                    value={stats.totalUsers} 
                    icon={Users} 
                    color="blue" 
                  />
                  <MetricCard 
                    loading={loading}
                    title="Active Users" 
                    value={stats.activeUsers} 
                    icon={LayoutDashboard} 
                    color="sky" 
                  />
                  <MetricCard 
                    loading={loading}
                    title="USDC Tx Volume" 
                    value={`$${stats.transactionVolume.toLocaleString(undefined, { minimumFractionDigits: 2 })}`} 
                    icon={ArrowRightLeft} 
                    color="emerald" 
                  />
                  <MetricCard 
                    loading={loading}
                    title="Net Stock Investments" 
                    value={`$${stats.netStockInvestments.toLocaleString(undefined, { minimumFractionDigits: 2 })}`} 
                    icon={TrendingUp} 
                    color="indigo" 
                  />
                </div>

            {/* Secondary Metrics (5 cards) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 lg:gap-6">
              <MetricCard 
                loading={loading}
                title="Standard Savings" 
                value={`$${stats.standardSavings.toLocaleString(undefined, { minimumFractionDigits: 2 })}`} 
                icon={DollarSign} 
                color="sky" 
              />
              <MetricCard 
                loading={loading}
                title="Shielded Savings" 
                value={`$${stats.shieldedSavings.toLocaleString(undefined, { minimumFractionDigits: 2 })}`} 
                icon={Shield} 
                color="purple" 
              />
              <MetricCard 
                loading={loading}
                title="Linked Wallets" 
                value={stats.totalWallets} 
                icon={Wallet} 
                color="orange" 
              />
              <MetricCard 
                loading={loading}
                title="Suspicious Activity" 
                value={stats.suspiciousFlags} 
                icon={AlertTriangle} 
                color="rose" 
                alert 
              />
              <MetricCard 
                loading={loading}
                title="Private Market Volume" 
                value={`₦${stats.totalPrivateMarketVolume.toLocaleString(undefined, { minimumFractionDigits: 2 })}`} 
                icon={Briefcase} 
                color="indigo" 
              />
            </div>

            {/* Charts Section */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              {/* User Signups */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 lg:p-8 hover:shadow-md transition-all duration-300">
                <div className="flex items-center justify-between mb-8">
                  <h3 className="font-bold text-lg text-slate-800 flex items-center gap-3">
                    <div className="w-1.5 h-6 bg-blue-500 rounded-full"></div>
                    User Signups
                  </h3>
                  <div className="bg-slate-100/80 rounded-xl p-0.5 flex border border-slate-200/50">
                    <button 
                      onClick={() => setTimeframe('daily')} 
                      className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-all ${timeframe === 'daily' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                    >
                      Daily
                    </button>
                    <button 
                      onClick={() => setTimeframe('monthly')} 
                      className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-all ${timeframe === 'monthly' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                    >
                      Monthly
                    </button>
                  </div>
                </div>
                <div className="h-[320px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={timeframe === 'daily' ? stats.charts.dailyUsers : stats.charts.monthlyUsers} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="colorUsers" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.2}/>
                          <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis 
                        dataKey="date" 
                        stroke="#94a3b8" 
                        fontSize={12} 
                        tickLine={false} 
                        axisLine={false} 
                        tickMargin={12} 
                        minTickGap={20} 
                      />
                      <YAxis 
                        stroke="#94a3b8" 
                        fontSize={12} 
                        tickLine={false} 
                        axisLine={false} 
                        tickMargin={10}
                      />
                      <Tooltip 
                        contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)' }}
                        cursor={{ stroke: '#cbd5e1', strokeWidth: 1, strokeDasharray: '4 4' }}
                      />
                      <Area 
                        type="monotone" 
                        dataKey="count" 
                        name="New Users" 
                        stroke="#3b82f6" 
                        strokeWidth={3} 
                        fillOpacity={1} 
                        fill="url(#colorUsers)" 
                        activeDot={{ r: 6, strokeWidth: 0, fill: '#2563eb' }} 
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Transaction Volume */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 lg:p-8 hover:shadow-md transition-all duration-300">
                <div className="flex items-center justify-between mb-8">
                  <h3 className="font-bold text-lg text-slate-800 flex items-center gap-3">
                    <div className="w-1.5 h-6 bg-emerald-500 rounded-full"></div>
                    USDC Tx Volume <span className="text-slate-400 font-normal text-sm ml-1">({timeframe})</span>
                  </h3>
                </div>
                <div className="h-[320px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={timeframe === 'daily' ? stats.charts.dailyTransactions : stats.charts.monthlyTransactions} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis 
                        dataKey="date" 
                        stroke="#94a3b8" 
                        fontSize={12} 
                        tickLine={false} 
                        axisLine={false} 
                        tickMargin={12} 
                        minTickGap={20} 
                      />
                      <YAxis 
                        stroke="#94a3b8" 
                        fontSize={12} 
                        tickLine={false} 
                        axisLine={false} 
                        tickMargin={10}
                        tickFormatter={(val) => `$${val >= 1000 ? (val/1000).toFixed(1)+'k' : val}`} 
                      />
                      <Tooltip 
                        formatter={(value: any) => [`$${Number(value || 0).toLocaleString()}`, 'Volume']}
                        cursor={{fill: '#f8fafc'}}
                        contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)' }}
                      />
                      <Bar 
                        name="Volume" 
                        dataKey="volume" 
                        fill="#10b981" 
                        radius={[6, 6, 0, 0]} 
                        barSize={timeframe === 'monthly' ? 32 : undefined} 
                        activeBar={{ fill: '#059669' }}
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
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                  <div>
                    <h2 className="text-2xl lg:text-3xl font-bold text-slate-800 tracking-tight">User Management</h2>
                    <p className="text-slate-500 mt-1 text-sm font-medium">View and manage all registered users on Corre.</p>
                  </div>
                </div>

                {usersError && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
                    {usersError}
                  </div>
                )}

                <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_10px_-3px_rgba(6,81,237,0.05)] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-xs uppercase tracking-wider font-semibold">
                          <th className="px-6 py-4">User Email</th>
                          <th className="px-6 py-4">Solana Wallet</th>
                          <th className="px-6 py-4">Date Joined</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {loadingUsers ? (
                          <tr>
                            <td colSpan={3} className="px-6 py-12 text-center text-slate-400">Loading users...</td>
                          </tr>
                        ) : usersList.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="px-6 py-12 text-center text-slate-400">No users found.</td>
                          </tr>
                        ) : (
                          usersList.map((user, idx) => (
                            <tr key={user.id || idx} className="hover:bg-slate-50/50 transition-colors">
                              <td className="px-6 py-4 font-medium text-slate-800">
                                {user.email || 'N/A'}
                              </td>
                              <td className="px-6 py-4 text-slate-500 font-mono text-xs">
                                {user.solana_wallet ? `${user.solana_wallet.slice(0, 6)}...${user.solana_wallet.slice(-4)}` : 'Not connected'}
                              </td>
                              <td className="px-6 py-4 text-slate-500">
                                {new Date(user.joined_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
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
                  <h2 className="text-2xl font-bold text-slate-900">Broadcast Announcement</h2>
                  <p className="text-sm text-slate-500 mt-1">
                    Send promotions, fee discounts, or product updates to users without touching code.
                  </p>
                </div>

                {/* Audience reach summary */}
                {audienceError && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
                    {audienceError}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="bg-white rounded-2xl border border-slate-200 p-4">
                    <p className="text-xs font-medium text-slate-500">Total Users (In-App Bell)</p>
                    <p className="text-2xl font-bold text-slate-900 mt-1">{audience ? audience.totalUsers.toLocaleString() : '...'}</p>
                  </div>
                  <div className="bg-white rounded-2xl border border-slate-200 p-4">
                    <p className="text-xs font-medium text-slate-500">Phone / Browser Push</p>
                    <p className="text-2xl font-bold text-emerald-600 mt-1">{audience ? audience.pushSubscribers.toLocaleString() : '...'}</p>
                  </div>
                  <div className="bg-white rounded-2xl border border-slate-200 p-4">
                    <p className="text-xs font-medium text-slate-500">Email Reachable (Resend)</p>
                    <p className="text-2xl font-bold text-indigo-600 mt-1">{audience ? audience.emailableUsers.toLocaleString() : '...'}</p>
                  </div>
                </div>

                {/* Composer */}
                <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-sm">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Title</label>
                    <input
                      type="text"
                      maxLength={140}
                      value={promoTitle}
                      onChange={(e) => setPromoTitle(e.target.value)}
                      placeholder="e.g. Weekend Offramp Discount — 50% Off Fees"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Message</label>
                    <textarea
                      rows={4}
                      maxLength={1000}
                      value={promoBody}
                      onChange={(e) => setPromoBody(e.target.value)}
                      placeholder="Cash out USD to your Nigerian bank account with reduced fees until Sunday midnight."
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Destination Page</label>
                      <select
                        value={promoActionUrl}
                        onChange={(e) => setPromoActionUrl(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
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
                      <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Campaign ID (Deduplication)</label>
                      <input
                        type="text"
                        value={promoCampaignId}
                        onChange={(e) => setPromoCampaignId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">Delivery Channels</label>
                    <div className="flex flex-wrap gap-4">
                      <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={promoChannels.inApp}
                          onChange={(e) => setPromoChannels((c) => ({ ...c, inApp: e.target.checked }))}
                          className="rounded border-slate-300"
                        />
                        In-App Alerts Bell
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={promoChannels.push}
                          onChange={(e) => setPromoChannels((c) => ({ ...c, push: e.target.checked }))}
                          className="rounded border-slate-300"
                        />
                        Phone / Browser Push
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={promoChannels.email}
                          onChange={(e) => setPromoChannels((c) => ({ ...c, email: e.target.checked }))}
                          className="rounded border-slate-300"
                        />
                        Email (Resend)
                      </label>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Test Recipient (Optional — Email or Privy User ID)
                    </label>
                    <input
                      type="text"
                      value={promoTestRecipient}
                      onChange={(e) => setPromoTestRecipient(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>

                  {broadcastError && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700">
                      {broadcastError}
                    </div>
                  )}

                  {broadcastResult && (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-800 flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                      <div>
                        <p className="font-semibold">
                          {broadcastResult.wasTest ? 'Test notification sent!' : 'Broadcast complete!'}
                        </p>
                        <p className="text-xs mt-0.5">
                          Targeted {broadcastResult.targetUsers} user(s) — {broadcastResult.inAppSaved} in-app, {broadcastResult.pushDelivered} push, {broadcastResult.emailsSent} email(s)
                          {broadcastResult.skippedDuplicates > 0 ? `, ${broadcastResult.skippedDuplicates} duplicate(s) skipped` : ''}.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      disabled={sendingBroadcast}
                      onClick={() => void triggerBroadcast(true)}
                      className="px-4 py-2.5 rounded-full border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Send Test to Me
                    </button>
                    <button
                      type="button"
                      disabled={sendingBroadcast}
                      onClick={() => void triggerBroadcast(false)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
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
