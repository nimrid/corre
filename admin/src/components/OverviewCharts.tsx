import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface ChartPoint {
  date: string;
  count: number;
  volume?: number;
}

interface OverviewChartsProps {
  loading?: boolean;
  statsError?: string;
  totalUsers: number;
  standardSavings: number;
  shieldedSavings: number;
  netStockInvestments: number;
  pajCompletedVolumeUsdc: number;
  charts: {
    dailyUsers: ChartPoint[];
    monthlyUsers: ChartPoint[];
    dailyTransactions: ChartPoint[];
    monthlyTransactions: ChartPoint[];
  };
}

function formatCompactUsd(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  if (abs === 0) return '$0';
  return `$${val.toFixed(0)}`;
}

function formatFullUsd(val: number): string {
  return `$${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDateLabel(raw: string, timeframe: 'daily' | 'monthly'): string {
  if (timeframe === 'monthly') {
    const [year, month] = raw.split('-').map(Number);
    if (!year || !month) return raw;
    const d = new Date(Date.UTC(year, month - 1, 1));
    return d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
  }
  const [year, month, day] = raw.split('-').map(Number);
  if (!year || !month || !day) return raw;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function generateMonthlyKeys(existing: string[]): string[] {
  const now = new Date();
  const keys: string[] = [];
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    keys.push(ym);
  }
  for (const k of existing) {
    if (!keys.includes(k)) keys.push(k);
  }
  return keys.sort().slice(-12);
}

function generateDailyKeys(existing: string[]): string[] {
  const now = new Date();
  const keys: string[] = [];
  for (let i = 29; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const ymd = d.toISOString().slice(0, 10);
    keys.push(ymd);
  }
  for (const k of existing) {
    if (!keys.includes(k) && k >= keys[0]) keys.push(k);
  }
  return keys.sort().slice(-30);
}

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number;
  dataKey?: string;
  payload?: {
    rawDate: string;
    label: string;
    count: number;
    cumulative?: number;
    volume?: number;
    txCount?: number;
  };
}

function EditorialTooltip({
  active,
  payload,
  mode,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
  mode: 'signups' | 'cumulative' | 'volume' | 'txCount';
}) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) return null;
  const row = payload[0].payload;

  return (
    <div className="rounded-xl bg-[#15100E] text-[#FAF8F5] px-3.5 py-2.5 shadow-lg border border-[#2F2520] text-xs space-y-1">
      <p className="text-[11px] font-medium text-[#B2A191]">{row.rawDate}</p>
      {mode === 'signups' && (
        <p className="font-mono tabular-nums text-sm font-semibold">
          {row.count.toLocaleString()} {row.count === 1 ? 'signup' : 'signups'}
        </p>
      )}
      {mode === 'cumulative' && (
        <div className="space-y-0.5">
          <p className="font-mono tabular-nums text-sm font-semibold">
            {(row.cumulative ?? 0).toLocaleString()} total users
          </p>
          <p className="text-[11px] text-[#B2A191]">+{row.count.toLocaleString()} in period</p>
        </div>
      )}
      {mode === 'volume' && (
        <div className="space-y-0.5">
          <p className="font-mono tabular-nums text-sm font-semibold">
            {formatFullUsd(row.volume ?? 0)}
          </p>
          <p className="text-[11px] text-[#B2A191]">
            {(row.txCount ?? 0).toLocaleString()} {(row.txCount ?? 0) === 1 ? 'transaction' : 'transactions'}
          </p>
        </div>
      )}
      {mode === 'txCount' && (
        <div className="space-y-0.5">
          <p className="font-mono tabular-nums text-sm font-semibold">
            {(row.txCount ?? 0).toLocaleString()} {(row.txCount ?? 0) === 1 ? 'tx' : 'txs'}
          </p>
          <p className="text-[11px] text-[#B2A191]">{formatFullUsd(row.volume ?? 0)} volume</p>
        </div>
      )}
    </div>
  );
}

export function OverviewCharts({
  loading = false,
  statsError = '',
  totalUsers,
  standardSavings,
  shieldedSavings,
  netStockInvestments,
  pajCompletedVolumeUsdc,
  charts,
}: OverviewChartsProps) {
  const [timeframe, setTimeframe] = useState<'daily' | 'monthly'>('monthly');
  const [userChartMode, setUserChartMode] = useState<'signups' | 'cumulative'>('signups');
  const [txChartMetric, setTxChartMetric] = useState<'volume' | 'txCount'>('volume');
  const [volumeScale, setVolumeScale] = useState<'linear' | 'log'>('log');

  // Continuous, zero-filled User Growth series
  const userSeries = useMemo(() => {
    const raw = timeframe === 'monthly' ? charts.monthlyUsers : charts.dailyUsers;
    const map = new Map(raw.map((p) => [p.date, p.count]));
    const keys =
      timeframe === 'monthly'
        ? generateMonthlyKeys(raw.map((p) => p.date))
        : generateDailyKeys(raw.map((p) => p.date));

    const periodSum = keys.reduce((acc, k) => acc + (map.get(k) ?? 0), 0);
    const startingTotal = Math.max(0, totalUsers - periodSum);

    return keys.reduce<
      { rawDate: string; label: string; count: number; cumulative: number }[]
    >((acc, k) => {
      const count = map.get(k) ?? 0;
      const prevCumulative = acc.length > 0 ? acc[acc.length - 1].cumulative : startingTotal;
      acc.push({
        rawDate: k,
        label: formatDateLabel(k, timeframe),
        count,
        cumulative: prevCumulative + count,
      });
      return acc;
    }, []);
  }, [charts.dailyUsers, charts.monthlyUsers, timeframe, totalUsers]);

  const userSummary = useMemo(() => {
    const total = userSeries.reduce((s, r) => s + r.count, 0);
    const peak = userSeries.reduce(
      (best, r) => (r.count > best.count ? r : best),
      { label: '—', count: 0 },
    );
    const avg = userSeries.length > 0 ? total / userSeries.length : 0;
    return { total, peak, avg };
  }, [userSeries]);

  // Continuous, zero-filled Activity & Volume series
  const txSeries = useMemo(() => {
    const raw = timeframe === 'monthly' ? charts.monthlyTransactions : charts.dailyTransactions;
    const map = new Map(raw.map((p) => [p.date, p]));
    const keys =
      timeframe === 'monthly'
        ? generateMonthlyKeys(raw.map((p) => p.date))
        : generateDailyKeys(raw.map((p) => p.date));

    return keys.map((k) => {
      const pt = map.get(k);
      const volume = pt?.volume ?? 0;
      return {
        rawDate: k,
        label: formatDateLabel(k, timeframe),
        volume,
        // Log scale in Recharts requires strictly positive values (> 0)
        logVolume: volume > 0 ? Math.max(1, volume) : 1,
        txCount: pt?.count ?? 0,
      };
    });
  }, [charts.dailyTransactions, charts.monthlyTransactions, timeframe]);

  const txSummary = useMemo(() => {
    const totalVol = txSeries.reduce((s, r) => s + r.volume, 0);
    const totalCount = txSeries.reduce((s, r) => s + r.txCount, 0);
    const nonZeroVols = txSeries.map((r) => r.volume).filter((v) => v > 0).sort((a, b) => a - b);
    const median = nonZeroVols.length > 0 ? nonZeroVols[Math.floor(nonZeroVols.length / 2)] : 0;
    const maxVol = nonZeroVols.length > 0 ? nonZeroVols[nonZeroVols.length - 1] : 0;
    const hasOutlierSkew = median > 0 && maxVol >= 10 && maxVol / median > 25;
    const peak = txSeries.reduce(
      (best, r) => (r.volume > best.volume ? r : best),
      { label: '—', volume: 0 },
    );
    return { totalVol, totalCount, peak, maxVol, hasOutlierSkew };
  }, [txSeries]);

  const useLogScale =
    txChartMetric === 'volume' &&
    volumeScale === 'log' &&
    txSummary.maxVol >= 10 &&
    txSummary.hasOutlierSkew;

  // Capital & Product Breakdown (strictly point-in-time net balances)
  const breakdownItems = useMemo(() => {
    const rows = [
      { label: 'Standard Savings (Net Principal)', value: standardSavings, color: '#402E25' },
      { label: 'Shielded Savings (Net Principal)', value: shieldedSavings, color: '#1F6F50' },
      { label: 'US Stocks (Net Principal)', value: netStockInvestments, color: '#C4B3A3' },
    ];
    const total = rows.reduce((s, r) => s + Math.max(0, r.value), 0);
    return { rows, total };
  }, [standardSavings, shieldedSavings, netStockInvestments]);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading analytics charts">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="h-7 w-56 rounded-lg bg-[#EFEAE2] animate-pulse" />
            <div className="h-3.5 w-80 max-w-full rounded-md bg-[#F3EFE8] animate-pulse" />
          </div>
          <div className="h-8 w-40 rounded-full bg-[#EFEAE2] animate-pulse" />
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="bg-white rounded-2xl border border-[#E6E0D6] p-6 flex flex-col min-w-0 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="h-5 w-36 rounded-md bg-[#EFEAE2] animate-pulse" />
                  <div className="h-3 w-44 rounded-md bg-[#F3EFE8] animate-pulse" />
                </div>
                <div className="h-7 w-32 rounded-full bg-[#F3EFE8] animate-pulse" />
              </div>
              <div className="grid grid-cols-3 gap-3 pb-4 border-b border-[#EFEAE2]">
                {[0, 1, 2].map((col) => (
                  <div key={col} className="space-y-1.5">
                    <div className="h-3 w-16 rounded bg-[#F3EFE8] animate-pulse" />
                    <div className="h-4 w-20 rounded bg-[#EFEAE2] animate-pulse" />
                  </div>
                ))}
              </div>
              <div className="h-64 w-full rounded-xl bg-[#FAF8F5] border border-[#EFEAE2] animate-pulse" />
            </div>
          ))}
        </div>
        <div className="bg-white rounded-2xl border border-[#E6E0D6] p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <div className="space-y-1.5">
              <div className="h-5 w-44 rounded-md bg-[#EFEAE2] animate-pulse" />
              <div className="h-3 w-64 max-w-full rounded-md bg-[#F3EFE8] animate-pulse" />
            </div>
            <div className="h-4 w-20 rounded bg-[#EFEAE2] animate-pulse" />
          </div>
          <div className="h-3 w-full rounded-full bg-[#EFEAE2] animate-pulse" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[0, 1, 2].map((col) => (
              <div
                key={col}
                className="h-16 rounded-xl border border-[#EFEAE2] bg-[#FAF8F5]/60 animate-pulse"
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Shared Timeframe Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl font-normal tracking-tight text-[#15100E]">
            Growth &amp; Activity Analytics
          </h2>
          <p className="text-xs text-[#7A6E65]">
            Continuous {timeframe === 'monthly' ? '12-month' : '30-day'} timeline across signups, volume, and transactions.
          </p>
        </div>
        <div className="bg-white rounded-full p-0.5 flex border border-[#E6E0D6]">
          {(
            [
              { id: 'monthly', label: '12 Months' },
              { id: 'daily', label: '30 Days' },
            ] as const
          ).map((tf) => (
            <button
              key={tf.id}
              type="button"
              onClick={() => setTimeframe(tf.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-full transition-colors ${
                timeframe === tf.id
                  ? 'bg-[#402E25] text-[#FAF8F5]'
                  : 'text-[#6B5E55] hover:text-[#15100E]'
              }`}
            >
              {tf.label}
            </button>
          ))}
        </div>
      </div>

      {/* Two-Column Primary Charts */}
      {statsError && (
        <p className="text-xs text-[#8C3B3B] bg-[#FDF2F2] border border-[#F0C8C8] rounded-xl px-3.5 py-2">
          Chart data may be incomplete while stats are unavailable.
        </p>
      )}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* 1. User Adoption Chart */}
        <div className="bg-white rounded-2xl border border-[#E6E0D6] p-6 flex flex-col min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="font-serif text-xl font-normal text-[#15100E]">User Adoption</h3>
              <p className="text-xs text-[#7A6E65]">
                {userChartMode === 'signups'
                  ? `New accounts per ${timeframe === 'monthly' ? 'month' : 'day'}`
                  : 'Cumulative registered accounts'}
              </p>
            </div>
            <div className="bg-[#FAF8F5] rounded-full p-0.5 flex border border-[#E6E0D6]">
              {(
                [
                  { id: 'signups', label: 'New' },
                  { id: 'cumulative', label: 'Cumulative' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setUserChartMode(m.id)}
                  className={`px-3 py-1 text-[11px] font-medium rounded-full transition-colors ${
                    userChartMode === m.id
                      ? 'bg-[#402E25] text-[#FAF8F5]'
                      : 'text-[#6B5E55] hover:text-[#15100E]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Inline Summary Strip */}
          <div className="grid grid-cols-3 gap-3 pb-4 mb-4 border-b border-[#EFEAE2]">
            <div>
              <p className="text-[11px] text-[#7A6E65]">Period Signups</p>
              <p className="font-mono tabular-nums text-sm font-semibold text-[#15100E]">
                {userSummary.total.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#7A6E65]">Peak {timeframe === 'monthly' ? 'Month' : 'Day'}</p>
              <p className="font-mono tabular-nums text-sm font-semibold text-[#15100E]">
                {userSummary.peak.count > 0
                  ? `${userSummary.peak.label} (${userSummary.peak.count})`
                  : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#7A6E65]">Avg / {timeframe === 'monthly' ? 'Mo' : 'Day'}</p>
              <p className="font-mono tabular-nums text-sm font-semibold text-[#15100E]">
                {userSummary.avg.toFixed(1)}
              </p>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {userChartMode === 'signups' ? (
                <BarChart data={userSeries} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFEAE2" />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    interval={timeframe === 'daily' ? 4 : 'preserveStartEnd'}
                    tick={{ fill: '#8E8278', fontSize: 11 }}
                    dy={6}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                    tick={{ fill: '#8E8278', fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ fill: '#FAF8F5' }}
                    content={<EditorialTooltip mode="signups" />}
                  />
                  <Bar
                    dataKey="count"
                    fill="#402E25"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              ) : (
                <AreaChart data={userSeries} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="correCumulativeFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1F6F50" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#1F6F50" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFEAE2" />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    interval={timeframe === 'daily' ? 4 : 'preserveStartEnd'}
                    tick={{ fill: '#8E8278', fontSize: 11 }}
                    dy={6}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                    tick={{ fill: '#8E8278', fontSize: 11 }}
                  />
                  <Tooltip content={<EditorialTooltip mode="cumulative" />} />
                  <Area
                    type="monotone"
                    dataKey="cumulative"
                    stroke="#1F6F50"
                    strokeWidth={2}
                    fill="url(#correCumulativeFill)"
                    dot={false}
                    activeDot={{ r: 4, fill: '#1F6F50', stroke: '#FFFFFF', strokeWidth: 2 }}
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        {/* 2. Platform Volume & Tx Count Chart */}
        <div className="bg-white rounded-2xl border border-[#E6E0D6] p-6 flex flex-col min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h3 className="font-serif text-xl font-normal text-[#15100E]">
                Platform Activity
              </h3>
              <p className="text-xs text-[#7A6E65]">
                Transfers, savings &amp; US stock trades
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {txChartMetric === 'volume' && txSummary.hasOutlierSkew && (
                <button
                  type="button"
                  onClick={() => setVolumeScale((s) => (s === 'log' ? 'linear' : 'log'))}
                  title="Switch between logarithmic and linear Y-axis when a large outlier month skews the chart"
                  className="px-2.5 py-1 text-[11px] font-medium rounded-full border border-[#E6E0D6] bg-[#FAF8F5] text-[#402E25] hover:bg-[#EFEAE2] transition-colors"
                >
                  {volumeScale === 'log' ? 'Log scale' : 'Linear'}
                </button>
              )}
              <div className="bg-[#FAF8F5] rounded-full p-0.5 flex border border-[#E6E0D6]">
                {(
                  [
                    { id: 'volume', label: 'Volume' },
                    { id: 'txCount', label: 'Tx Count' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setTxChartMetric(m.id)}
                    className={`px-3 py-1 text-[11px] font-medium rounded-full transition-colors ${
                      txChartMetric === m.id
                        ? 'bg-[#402E25] text-[#FAF8F5]'
                        : 'text-[#6B5E55] hover:text-[#15100E]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Inline Summary Strip */}
          <div className="grid grid-cols-3 gap-3 pb-4 mb-4 border-b border-[#EFEAE2]">
            <div>
              <p className="text-[11px] text-[#7A6E65]">Period Volume</p>
              <p className="font-mono tabular-nums text-sm font-semibold text-[#15100E]">
                {formatCompactUsd(txSummary.totalVol)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#7A6E65]">Transactions</p>
              <p className="font-mono tabular-nums text-sm font-semibold text-[#15100E]">
                {txSummary.totalCount.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#7A6E65]">Peak Volume</p>
              <p className="font-mono tabular-nums text-sm font-semibold text-[#15100E]">
                {txSummary.peak.volume > 0
                  ? `${txSummary.peak.label} (${formatCompactUsd(txSummary.peak.volume)})`
                  : '—'}
              </p>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {txChartMetric === 'volume' ? (
                <BarChart data={txSeries} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFEAE2" />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    interval={timeframe === 'daily' ? 4 : 'preserveStartEnd'}
                    tick={{ fill: '#8E8278', fontSize: 11 }}
                    dy={6}
                  />
                  <YAxis
                    scale={useLogScale ? 'log' : 'auto'}
                    domain={useLogScale ? [1, 'auto'] : [0, 'auto']}
                    allowDataOverflow={useLogScale}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#8E8278', fontSize: 11 }}
                    tickFormatter={(v) => formatCompactUsd(Number(v) || 0)}
                  />
                  <Tooltip
                    cursor={{ fill: '#FAF8F5' }}
                    content={<EditorialTooltip mode="volume" />}
                  />
                  <Bar
                    dataKey={useLogScale ? 'logVolume' : 'volume'}
                    fill="#957A6B"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              ) : (
                <AreaChart data={txSeries} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="correTxCountFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#402E25" stopOpacity={0.18} />
                      <stop offset="95%" stopColor="#402E25" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFEAE2" />
                  <XAxis
                    dataKey="label"
                    axisLine={false}
                    tickLine={false}
                    interval={timeframe === 'daily' ? 4 : 'preserveStartEnd'}
                    tick={{ fill: '#8E8278', fontSize: 11 }}
                    dy={6}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                    tick={{ fill: '#8E8278', fontSize: 11 }}
                  />
                  <Tooltip content={<EditorialTooltip mode="txCount" />} />
                  <Area
                    type="monotone"
                    dataKey="txCount"
                    stroke="#402E25"
                    strokeWidth={2}
                    fill="url(#correTxCountFill)"
                    dot={false}
                    activeDot={{ r: 4, fill: '#402E25', stroke: '#FFFFFF', strokeWidth: 2 }}
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* 3. Capital & Product Mix Strip */}
      <div className="bg-white rounded-2xl border border-[#E6E0D6] p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <div>
            <h3 className="font-serif text-xl font-normal text-[#15100E]">
              Capital &amp; Product Mix
            </h3>
            <p className="text-xs text-[#7A6E65]">
              Point-in-time net balances across USD savings vaults and US equities
            </p>
          </div>
          <span className="font-mono tabular-nums text-sm font-semibold text-[#15100E]">
            {formatFullUsd(breakdownItems.total)}
          </span>
        </div>

        {/* Proportional Stacked Bar (Net Balances Only) */}
        <div className="h-3 w-full rounded-full bg-[#EFEAE2] overflow-hidden flex mb-4">
          {breakdownItems.rows.map((item) => {
            const pct =
              breakdownItems.total > 0
                ? (Math.max(0, item.value) / breakdownItems.total) * 100
                : 0;
            if (pct <= 0) return null;
            return (
              <div
                key={item.label}
                style={{ width: `${Math.max(pct, 1.5)}%`, backgroundColor: item.color }}
                title={`${item.label}: ${formatFullUsd(item.value)} (${pct.toFixed(1)}%)`}
                className="h-full transition-all"
              />
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {breakdownItems.rows.map((item) => {
            const pct =
              breakdownItems.total > 0
                ? (Math.max(0, item.value) / breakdownItems.total) * 100
                : 0;
            return (
              <div
                key={item.label}
                className="rounded-xl border border-[#EFEAE2] bg-[#FAF8F5]/60 px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2 mb-1">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="text-[11px] font-medium text-[#6B5E55] truncate">
                    {item.label}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono tabular-nums text-sm font-semibold text-[#15100E]">
                    {formatFullUsd(item.value)}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-[#7A6E65]">
                    {pct.toFixed(1)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Companion Callout: Cumulative Flow (kept separate from point-in-time net balances) */}
        <div className="mt-4 pt-4 border-t border-[#EFEAE2] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-wider bg-[#F3EFE8] text-[#6B5E55] border border-[#E6E0D6]">
              Cumulative Flow
            </span>
            <span className="text-xs font-medium text-[#402E25]">
              PAJ Ramp Settled Volume
            </span>
          </div>
          <span className="font-mono tabular-nums text-sm font-semibold text-[#15100E]">
            {formatFullUsd(pajCompletedVolumeUsdc)}
          </span>
        </div>
      </div>
    </div>
  );
}
