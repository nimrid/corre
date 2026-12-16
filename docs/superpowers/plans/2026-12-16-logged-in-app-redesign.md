# Corre Logged-In App Redesign (Pass 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild Corre’s logged-in app shell, Editorial Bento dashboard, and 4 core hub pages (`Invest`, `Save`, `Send`, `AIGuide`) in Bone White Light (with Dark mode toggle), and wrap all 12 remaining logged-in subpages in the shared shell with clean light-mode contrast.

**Architecture:** Mount `next-themes` (`defaultTheme="light"`) at the app root, centralize deduplicated multi-wallet USDC + Lulo savings + pending-cooldown balance fetching in a shared React Query hook (`usePortfolioBalances`) backed by pure unit-tested math helpers (`portfolioMath.ts`), replace `<Navigation />` across logged-in routes with a responsive `<AppShell>` (desktop sidebar + top utility bar + `WalletsDrawer` + mobile 5-tab bottom bar), and upgrade `Home` and the 4 hubs to Bone White Editorial craft while preserving 100% of existing Privy, Sunrise, GetEquity, Lulo, and PAJ Ramp behavior.

**Tech Stack:** Vite, React 18, TypeScript, Tailwind CSS v3, shadcn/ui (Radix Sheet, Dialog, DropdownMenu, Tabs, Skeleton), React Router v6, TanStack React Query, `next-themes`, `lucide-react`, Node v23 `node --experimental-strip-types --test`.

**Spec:** [docs/superpowers/specs/2026-12-16-logged-in-app-redesign-design.md](../specs/2026-12-16-logged-in-app-redesign-design.md)

## Global Constraints

- Brand source of truth is [brand.md](../../../brand.md): Bone White Light (`#FAF8F5` bg, `#FFFFFF` card, `#402E25` primary, `#15100E` fg) as default, Bone White Dark (`#090705` bg, `#14110E` card, `#E1D6C6` primary, `#F4F1ED` fg) via `.dark` toggle.
- Typography: `font-serif` (`Instrument Serif`) for hero/editorial section headings only; `font-sans` (`Inter`) for UI chrome, nav, buttons, and body; `font-mono tabular-nums` (`JetBrains Mono`) for all currency totals, share counts, APYs, P&L percentages, and wallet addresses.
- Zero 2022 crypto jargon on primary consumer screens (no "DeFi", "SPL", or raw wallet addresses leading the hero) and zero purple/blue/cyan neon blur orbs.
- Vault naming & liquidity accuracy: **Standard** (`/save/regular`) = higher APY with **~24-hour withdrawal cooldown**; **Shielded** (`/save/protected`) = auto-protected against protocol risk with **instant withdrawals anytime**.
- Preserve all existing React Router URLs, Privy auth/signer delegation, Sunrise stock quotes/trades, GetEquity RWA holdings, Lulo vaults, PAJ Ramp sessions, and MCP deep-link query params (`?amount=`, `?shares=`, `?action=`).
- Use specific Tailwind transitions (`transition-colors`, `transition-opacity`, `transition-transform`) — never `transition-all`.
- Do not modify public marketing/legal pages (`Index`, `About`, `Terms`, `Privacy`, `Disclaimer`, `Login`) or add new backend endpoints.

## Review Focus

1. **Duplicate & mixed-case wallet addresses across Privy `wallets` and `user.linkedAccounts`** — must deduplicate case-insensitively for `0x` Arc addresses and exact-match for base58 Solana addresses so Total Portfolio and Available Cash never double-count. *(Pinned in Task 2 tests.)*
2. **Pending 24h Lulo Standard withdrawal cooldowns (`nativeAmount` in 6-decimal base units)** — must convert `Number(nativeAmount) / 1e6`, stay counted inside `Total Portfolio` and `savingsUsd`, and render a quiet `"Pending withdrawal"` sublabel on the Standard Savings row so funds never appear to vanish for 24 hours. *(Pinned in Task 2 tests & Task 5.)*
3. **Partial RPC or Lulo API failure (or missing `VITE_LULO_API_KEY`)** — must degrade gracefully per bucket (returning `0` for the failed bucket without throwing) so Cash, Savings, or Stocks still render cleanly. *(Pinned in Task 2 tests & Task 5.)*
4. **Signed-out ChatGPT/Claude MCP deep links (`/invest/us-stocks/:mint?amount=50`, `/save/regular?amount=100`, etc.)** — `AppShell` must NOT redirect unauthenticated users away from non-`/home` routes; it renders a signed-out top bar with an in-place `Log in` button so the URL and query params survive auth. *(Pinned in Task 3 & verified in Task 7.)*
5. **Dark-only classes and fixed-navbar `py-24` spacing inside the 12 wrapped subpages** — must eliminate illegible light-mode text (`text-white` on card/background, `bg-black/40`, `text-purple-400`, `text-amber-400` without light variant) and remove `py-24` offsets once wrapped in `AppShell`, with bottom padding clearing the mobile tab bar. *(Pinned in Task 7 verification.)*

---

## File Structure Overview

- **Modify:** `.gitignore`, `frontend/src/index.css`, `frontend/src/App.tsx`
- **Create:** `frontend/src/utils/portfolioMath.ts`, `frontend/src/utils/portfolioMath.test.ts`
- **Create:** `frontend/src/hooks/usePortfolioBalances.ts`
- **Create:** `frontend/src/components/layout/WalletsDrawer.tsx`, `frontend/src/components/layout/AppShell.tsx`
- **Modify:** `frontend/src/components/MCPAgentBanner.tsx`, `frontend/src/components/dashboard/TransactionHistory.tsx`, `frontend/src/components/dashboard/BalanceComponents.tsx`
- **Modify (Core Hubs):** `frontend/src/pages/Home.tsx`, `frontend/src/pages/Invest.tsx`, `frontend/src/pages/Save.tsx`, `frontend/src/pages/Send.tsx`, `frontend/src/pages/AIGuide.tsx`
- **Modify (Wrapped Subpages):** `InvestUSStocks.tsx`, `InvestStockDetails.tsx`, `InvestPrivateMarket.tsx`, `InvestPrivateMarketDetails.tsx`, `SaveRegular.tsx`, `SaveProtected.tsx`, `SendWallet.tsx`, `SendBank.tsx`, `SendBankAfrica.tsx`, `BuyUSDC.tsx`, `BuyUSDCNaira.tsx`, `Referrals.tsx`

---

### Task 1: Theme Provider, Bone White Surface Baseline & Repo Hygiene

**Files:**
- Modify: `.gitignore`
- Modify: `frontend/src/index.css:120-133`
- Modify: `frontend/src/App.tsx:1-20,155-199`

**Interfaces:**
- Consumes: `ThemeProvider` from `next-themes` (already in `frontend/package.json`), Bone White tokens in `frontend/src/index.css`.
- Produces: Global `ThemeProvider` context (`attribute="class"`, `defaultTheme="light"`, `enableSystem={false}`, `storageKey="corre-theme"`), Bone White `.glass-card` utility (`bg-card border border-border shadow-sm`).

- [ ] **Step 1: Add local design artifact directories to `.gitignore`**

Append `.brand-preview/` and `.superpowers/` to `.gitignore` if not already present.

- [ ] **Step 2: Update `.glass-card` in `frontend/src/index.css`**

Replace `.glass-card { @apply bg-card/40 backdrop-blur-xl border border-border/50; }` with:
```css
.glass-card {
  @apply bg-card border border-border shadow-sm;
}
```
Also update the base `body` class in `@layer base` from `font-body` to `font-sans` so `Inter` applies cleanly via `--font-sans`.

- [ ] **Step 3: Mount `ThemeProvider` in `frontend/src/App.tsx`**

Import `{ ThemeProvider } from "next-themes"` and wrap the app root (both the `!ready` screen and the main `QueryClientProvider` tree) with:
```tsx
<ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="corre-theme">
```

- [ ] **Step 4: Verify TypeScript compilation**

Run: `cd frontend && npx tsc --noEmit`
Expected: Exit code 0 with zero TypeScript errors.

- [ ] **Step 5: Commit**

```bash
git add .gitignore frontend/src/index.css frontend/src/App.tsx
git commit -m "feat(frontend): mount next-themes Bone White Light default and clean card utility"
```

---

### Task 2: Portfolio Math, Wallet Deduplication & Shared Balance Hook (TDD)

**Files:**
- Create: `frontend/src/utils/portfolioMath.ts`
- Create: `frontend/src/utils/portfolioMath.test.ts`
- Create: `frontend/src/hooks/usePortfolioBalances.ts`

**Interfaces:**
- Consumes: `fetchSolanaUsdcBalance`, `SOLANA_USDC_MINT` from `@/services/solanaRpc`; `getArcPublicClient` from `@/config/arcChain`; `formatEther` from `viem`; `apiFetch` from `@/services/apiClient`; `@tanstack/react-query`.
- Produces:
  - `dedupeWallets(inputs: RawWalletInput[]): NormalizedWallet[]` in `frontend/src/utils/portfolioMath.ts`
  - `parsePendingUsdcAmount(nativeAmount: string | number | null | undefined): number` in `frontend/src/utils/portfolioMath.ts`
  - `computePortfolioSummary(input: PortfolioSummaryInput): PortfolioSummary` in `frontend/src/utils/portfolioMath.ts`
  - `filterActivityCategory(itemType: ActivityCategory, activeFilter: ActivityFilter): boolean` in `frontend/src/utils/portfolioMath.ts`
  - `usePortfolioBalances(params: UsePortfolioBalancesParams): PortfolioBalancesResult` in `frontend/src/hooks/usePortfolioBalances.ts`

- [ ] **Step 1: Write failing unit tests in `frontend/src/utils/portfolioMath.test.ts`**

Create `frontend/src/utils/portfolioMath.test.ts` using `node:test` and `node:assert/strict` with tests covering:
- `dedupeWallets`: deduplicates Solana wallets by exact address and Arc/EVM (`0x...`) wallets case-insensitively (`0xAbC` vs `0xabc`), keeping the first client label (`Embedded` over `Linked`), and ignores entries without an address.
- `parsePendingUsdcAmount`: converts `"500000000"` → `500`, `1250000` → `1.25`, `null`/`undefined`/`""`/`"NaN"` → `0`.
- `computePortfolioSummary`: sums `solanaCashUsd + arcCashUsd` into `cashUsd`; sums `standardSavingsUsd + shieldedSavingsUsd + pendingWithdrawalUsd` into `savingsUsd` (Review Focus #2); separates `usStocksUsd` and `africanMarketsUsd`; computes exact `totalUsd`; handles `undefined`/`NaN` buckets safely as `0` (Review Focus #3).
- `filterActivityCategory`: returns `true` for `"all"` and exact matches for `"trades" | "savings" | "transfers" | "bank"`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-strip-types --test frontend/src/utils/portfolioMath.test.ts`
Expected: FAIL with module not found (`portfolioMath.ts`).

- [ ] **Step 3: Implement `frontend/src/utils/portfolioMath.ts`**

Export exact types and pure functions:
- `export type WalletNetwork = "solana" | "arc";`
- `export interface RawWalletInput { address?: string | null; network: WalletNetwork; label?: string; isLinked?: boolean; }`
- `export interface NormalizedWallet { address: string; network: WalletNetwork; label: string; isLinked: boolean; }`
- `export interface PortfolioSummaryInput { solanaCashUsd?: number; arcCashUsd?: number; standardSavingsUsd?: number; shieldedSavingsUsd?: number; pendingWithdrawalUsd?: number; usStocksUsd?: number; africanMarketsUsd?: number; }`
- `export interface PortfolioSummary { cashUsd: number; solanaCashUsd: number; arcCashUsd: number; savingsUsd: number; standardSavingsUsd: number; shieldedSavingsUsd: number; pendingWithdrawalUsd: number; usStocksUsd: number; africanMarketsUsd: number; totalUsd: number; }`
- `export type ActivityCategory = "trades" | "savings" | "transfers" | "bank";`
- `export type ActivityFilter = "all" | ActivityCategory;`
- Implement `dedupeWallets`, `parsePendingUsdcAmount`, `computePortfolioSummary`, `filterActivityCategory`.

- [ ] **Step 4: Run unit tests to verify they pass**

Run: `node --experimental-strip-types --test frontend/src/utils/portfolioMath.test.ts`
Expected: PASS (all test cases green).

- [ ] **Step 5: Implement `frontend/src/hooks/usePortfolioBalances.ts`**

Create `usePortfolioBalances({ privyUserId, solanaWallets, arcWallets, primarySolanaAddress })` using `useQuery` (`staleTime: 15_000`):
- Deduplicates `solanaWallets` and `arcWallets` via `dedupeWallets`.
- Fetches Solana USDC balances via `Promise.allSettled` calling `fetchSolanaUsdcBalance(address)` and Arc native USDC balances via `Promise.allSettled` calling `getArcPublicClient().getBalance({ address })` + `formatEther` (failed wallets degrade to `0` rather than rejecting the whole query).
- Fetches Lulo savings non-blockingly when `primarySolanaAddress` and `import.meta.env.VITE_LULO_API_KEY` exist:
  - `GET https://api.lulo.fi/v1/account.getAccount?owner=${primarySolanaAddress}` → extracts `standardSavingsUsd = Number(data?.maxWithdrawable?.regular?.[SOLANA_USDC_MINT] ?? 0)` and `shieldedSavingsUsd = Number(data?.pusdUsdBalance ?? 0)`.
  - `GET /withdrawals/pending?privyUserId=${encodeURIComponent(privyUserId)}` (with Lulo `v1/account.withdrawals.listPendingWithdrawals?owner=...` fallback if backend returns empty) → sums `parsePendingUsdcAmount(w.nativeAmount)` for `w.mintAddress === SOLANA_USDC_MINT`.
- Returns `{ wallets: Array<NormalizedWallet & { balanceUsd: number }>, solanaWallets, arcWallets, solanaCashUsd, arcCashUsd, cashUsd, standardSavingsUsd, shieldedSavingsUsd, pendingWithdrawalUsd, savingsUsd, isLoading, isFetching, refetch }`.

- [ ] **Step 6: Verify TypeScript compilation and tests**

Run: `node --experimental-strip-types --test frontend/src/utils/portfolioMath.test.ts && (cd frontend && npx tsc --noEmit)`
Expected: All tests PASS and `tsc` exits 0.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/utils/portfolioMath.ts frontend/src/utils/portfolioMath.test.ts frontend/src/hooks/usePortfolioBalances.ts
git commit -m "feat(frontend): add deduplicated portfolio math and shared balance hook"
```

---

### Task 3: Shared Editorial Wealth `AppShell` & `WalletsDrawer`

**Files:**
- Create: `frontend/src/components/layout/WalletsDrawer.tsx`
- Create: `frontend/src/components/layout/AppShell.tsx`

**Interfaces:**
- Consumes: `usePortfolioBalances` from `@/hooks/usePortfolioBalances`; `WalletQRDialog` from `@/components/dashboard/WalletComponents`; `Sheet` primitives from `@/components/ui/sheet`; `DropdownMenu` primitives from `@/components/ui/dropdown-menu`; `usePrivy`, `useSigners`, `useWallets` (EVM & Solana); `useTheme` from `next-themes`.
- Produces:
  - `WalletsDrawer({ open, onOpenChange, wallets, isLoading, onRefresh }: WalletsDrawerProps)`
  - `AppShell({ children, title, subtitle, maxWidth }: AppShellProps)` where `maxWidth?: "default" | "narrow" | "wide"` (default `"default"` = `max-w-6xl`, `"narrow"` = `max-w-3xl`, `"wide"` = `max-w-7xl`).
  - `useAppShell(): { openWallets: () => void }` context hook exported from `AppShell.tsx` so child pages like `Home.tsx` can open the single shared `WalletsDrawer` without duplicating drawer state.

- [ ] **Step 1: Implement `frontend/src/components/layout/WalletsDrawer.tsx`**

Build a right-side Radix `Sheet` (`bg-background border-l border-border`) showing:
- Header (`font-serif text-2xl font-normal`: `Your wallets`) + Refresh icon button.
- Segmented network tabs (`Solana` | `Arc`) showing deduplicated wallet rows for each network with:
  - Label (`Embedded · Solana` / `Linked · Arc`), truncated address (`font-mono`), Copy address button (with toast), and `WalletQRDialog` trigger.
  - Right-aligned live USDC balance (`font-mono tabular-nums`), using `Skeleton` while loading.
- Empty state with plain copy (`No Solana/Arc wallet connected yet`) and **zero** `/settings` link.

- [ ] **Step 2: Implement `frontend/src/components/layout/AppShell.tsx`**

Build the responsive Editorial Wealth shell:
- **Desktop Left Sidebar (`hidden md:flex md:flex-col md:w-60 md:fixed md:inset-y-0 bg-background border-r border-border`):**
  - Brand mark linking to `/home`: `/corre_logo.png` + `Corre` in `font-serif text-2xl` + subtle neutral `Beta` badge (`bg-muted text-muted-foreground border border-border`).
  - 5 nav links using `useLocation().pathname` active matching:
    - `Home` (`/home`)
    - `Invest` (`/invest`, matches `/invest*`)
    - `Save & Earn` (`/save`, matches `/save*`)
    - `Send & Cash Out` (`/send`, matches `/send*` and `/buy-usdc*`)
    - `AI Autopilot` (`/ai-guide`)
  - Active style: `bg-card border border-border text-foreground font-semibold shadow-sm`; inactive: `text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors`.
  - Sidebar footer: compact `Invite friends` card (`/referrals`) + quiet external `Community` link (`https://t.me/+_ExsYWddoeNmZTA0`).
- **Top Utility Bar (`sticky top-0 z-30 h-14 bg-background/90 backdrop-blur-sm border-b border-border`):**
  - Left: Mobile brand mark (`md:hidden`) and optional `subtitle` / greeting on desktop (`hidden md:block text-xs text-muted-foreground`).
  - Right when `authenticated`:
    1. Calm AI status pill: checks Privy `solWallet` delegation (`!solWallet.delegated`, same logic as `Navigation.tsx`). If delegation needed: calm outlined pill (`Authorize AI`, invoking `addSigners` with `VITE_PRIVY_SIGNER_ID` and toast feedback — no pulsing red destructive button). If delegated: quiet pill with emerald dot (`AI Ready` → `/ai-guide`).
    2. `Wallets` button opening `WalletsDrawer` (passing data from `usePortfolioBalances`).
    3. Theme toggle button (`useTheme()`, toggles `light` ↔ `dark` with `Sun`/`Moon` icon and accessible `aria-label`).
    4. Account dropdown (`DropdownMenu`) with user initials avatar, email/name header, `Invite friends` (`/referrals`), `Community` external link, and `Log out` (`logout()`).
  - Right when `ready && !authenticated` (Review Focus #4 — preserves MCP deep links without redirecting):
    1. Theme toggle button.
    2. Clean primary `Log in` pill calling `login()` in place.
- **Main Scroll Area (`md:pl-60 min-h-screen flex flex-col bg-background text-foreground`):**
  - Content wrapper: `flex-1 w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 md:pb-10` with width class from `maxWidth`.
- **Mobile Bottom Tab Bar (`fixed bottom-0 inset-x-0 z-40 md:hidden bg-card/95 backdrop-blur-md border-t border-border pb-[env(safe-area-inset-bottom)]`):**
  - 5 equal tabs: `Home · Invest · Save · Send · AI` with crisp active pill indicator and `transition-colors`.

- [ ] **Step 3: Verify TypeScript compilation**

Run: `cd frontend && npx tsc --noEmit`
Expected: Exit code 0.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/layout/WalletsDrawer.tsx frontend/src/components/layout/AppShell.tsx
git commit -m "feat(frontend): add Bone White AppShell and WalletsDrawer"
```

---

### Task 4: Redesigned `MCPAgentBanner` & `TransactionHistory` Ledger

**Files:**
- Modify: `frontend/src/components/MCPAgentBanner.tsx`
- Modify: `frontend/src/components/dashboard/TransactionHistory.tsx`

**Interfaces:**
- Consumes: `ActivityCategory`, `ActivityFilter`, `filterActivityCategory` from `@/utils/portfolioMath`.
- Produces:
  - `MCPAgentBanner` (zero neon blur orbs, Bone White `bg-brand-bg` surface, same Quick Connect ChatGPT/Claude modal restyled in Bone White)
  - `TransactionHistory` (same props signature as existing `TransactionHistoryProps`, adding internal category filter pills + 8-item default limit with `"Show all"` toggle)

- [ ] **Step 1: Redesign `frontend/src/components/MCPAgentBanner.tsx`**

- Remove `from-primary/10 via-purple-500/10 to-blue-500/10`, blur orbs (`bg-primary/20 blur-3xl`, `bg-purple-500/20 blur-3xl`), and `text-emerald-400` dark-only styles.
- Render a compact Bone White card (`rounded-2xl border border-border bg-brand-bg p-6 space-y-4`) suited for the right-hand Editorial Bento column:
  - Uppercase kicker `AI AUTOPILOT · MCP` + quiet `mcp.corre.bond` mono badge.
  - `font-serif text-2xl font-normal tracking-tight text-foreground`: `Run Corre inside ChatGPT & Claude`.
  - Concise 2-line muted copy explaining portfolio checks, savings yields, and hands-free stock trades.
  - Action row: solid primary pill `Connect Assistant` (opens existing `Dialog`) and secondary pill `Setup Guide` (`/ai-guide`).
- Restyle the Quick Connect `Dialog` in crisp Bone White tokens (`bg-card`, `bg-muted`, `border-border`, `font-mono`, zero dark-only opacity hacks).

- [ ] **Step 2: Redesign `frontend/src/components/dashboard/TransactionHistory.tsx`**

Keep `TransactionHistoryProps` unchanged so `Home.tsx` passes the exact same data from `useTransactionHistory`:
- Wrap in clean `rounded-2xl border border-border bg-card p-6`.
- Header row: `font-serif text-2xl font-normal`: `Recent activity` + horizontal filter pills (`All`, `Trades`, `Savings`, `Transfers`, `Bank`) using `filterActivityCategory` from `@/utils/portfolioMath`.
- Normalize all 5 source arrays (`stockHistory` → `"trades"`, `privateMarketHistory` confirmed → `"trades"`, `savingsActivity` → `"savings"`, `transactions` → `"transfers"`, `fiatTransactions` → `"bank"`) into a single chronological list sorted newest-first, mapping vault labels accurately (`Standard savings` / `Shielded savings`).
- Render clean typographic ledger rows (`divide-y divide-border`): plain-English title, formatted timestamp + subtle source/status caption, right-aligned `font-mono tabular-nums` signed amount (positive in `text-emerald-700 dark:text-emerald-400`, outgoing in `text-foreground`), and subtle `ExternalLink` receipt icon when `getExplorerUrl(...)` returns a URL.
- Show the latest 8 rows by default with a `"Show all (N)"` / `"Show less"` toggle when `filteredItems.length > 8`.

- [ ] **Step 3: Verify TypeScript compilation**

Run: `cd frontend && npx tsc --noEmit`
Expected: Exit code 0.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/MCPAgentBanner.tsx frontend/src/components/dashboard/TransactionHistory.tsx
git commit -m "feat(frontend): redesign MCPAgentBanner and TransactionHistory in Bone White"
```

---

### Task 5: Editorial Bento Dashboard (`Home.tsx`) & Balance Cleanup

**Files:**
- Modify: `frontend/src/pages/Home.tsx`
- Modify: `frontend/src/components/dashboard/BalanceComponents.tsx` (update `TotalBalance` / `Balance` typography to `font-mono tabular-nums` and drop legacy Base `8453` ERC-20 fetch if unused or keep `Balance` clean for any callers)

**Interfaces:**
- Consumes: `AppShell`, `useAppShell` from `@/components/layout/AppShell`; `usePortfolioBalances` from `@/hooks/usePortfolioBalances`; `computePortfolioSummary` from `@/utils/portfolioMath`; `MCPAgentBanner`, `TransactionHistory`, `WalletQRDialog`; existing `useTransactionHistory`, `usePajSession`, `fetchSunriseStocks`, `fetchUserRwaHolding`, `fetchRwaAsset`, `fetchJupiterExchangeRate`, `fetchTokensAsset`.
- Produces: Redesigned `/home` Editorial Bento page inside `AppShell`.

- [ ] **Step 1: Audit `BalanceComponents.tsx` callers and update cleanly**

Check callers of `Balance` and `TotalBalance` via `git grep`. Update `Balance` text to `font-mono tabular-nums text-base font-semibold` and update `TotalBalance` (if kept exported) to sum Solana + Arc USDC without legacy Base `8453` `ethers` calls.

- [ ] **Step 2: Rebuild `frontend/src/pages/Home.tsx` into Editorial Bento**

Keep all existing data logic (`/users/upsert` sync, `!authenticated` → `navigate("/")`, `usePajSession`, `useTransactionHistory`, `fetchStocks` for Sunrise + GetEquity RWA holdings) and wire `usePortfolioBalances`:
1. Wrap page in `<AppShell subtitle="Markets open 24/7">`.
2. **Hero Card (`rounded-2xl border border-border bg-brand-bg p-6 sm:p-8`):**
   - Kicker `TOTAL PORTFOLIO`.
   - Unified `summary.totalUsd` from `computePortfolioSummary` in `font-mono tabular-nums text-3xl sm:text-4xl font-semibold tracking-tight` (with `Skeleton` while initial cash balances load).
   - Breakdown sub-line (`$X Cash · $Y Savings · $Z US Stocks · $W African Markets`, showing only non-zero buckets or `$0.00 Cash` when all zero).
   - 4-pill action strip: `+ Add Cash` (`/buy-usdc`, primary pill), `Invest` (`/invest`), `Save` (`/save`), `Cash Out` (`/send/bank`).
3. **2-Column Editorial Bento (`grid grid-cols-1 lg:grid-cols-12 gap-6 items-start`):**
   - **Left Column (`lg:col-span-7 xl:col-span-8 space-y-6`):**
     - **Your Holdings Card (`rounded-2xl border border-border bg-card p-6`):**
       - Header: `font-serif text-2xl font-normal` `Your holdings`, manual refresh button (`fetchStocks(true)` + `balances.refetch()`), and `Explore markets →` link (`/invest`).
       - Always expanded (remove `stocksOpen` toggle; load `fetchStocks()` automatically once `primarySolanaAddress` resolves).
       - Unified rows combining:
         - US Stock positions (`stockBalances` where `!isRwa`) → `/invest/us-stocks/:mint`
         - African Private Market positions (`stockBalances` where `isRwa`) → `/invest/private-market/:id`
         - Dollar Savings rows when `> 0`: **Dollar Savings (Shielded)** (`shieldedSavingsUsd`, sublabel `Instant withdrawals`) → `/save/protected`; **Dollar Savings (Standard)** (`standardSavingsUsd + pendingWithdrawalUsd`, sublabel showing `~24h cooldown` or `Includes $X pending withdrawal` when `pendingWithdrawalUsd > 0`) → `/save/regular`.
       - Warm editorial empty state when all holdings and savings are `0` with CTAs to `/invest` and `/save`.
     - **`<TransactionHistory ... />`** directly below Holdings.
   - **Right Column (`lg:col-span-5 xl:col-span-4 space-y-6`):**
     - **`<MCPAgentBanner />`**
     - **Available Cash Card (`rounded-2xl border border-border bg-card p-6 space-y-4`):**
       - Header: `AVAILABLE CASH` kicker + subtle `Solana` / `Arc` segmented pill (`activeNetwork`).
       - Active network's deduplicated cash total (`solanaCashUsd` or `arcCashUsd`) in `font-mono tabular-nums text-2xl font-semibold`, plus helper copy `Ready to invest or cash out to bank`.
       - Bottom strip (`border-t border-border pt-3 flex items-center justify-between`): primary truncated address (`font-mono text-xs text-muted-foreground`), `+N more` badge if >1 wallet on that network, Copy button, `WalletQRDialog` trigger, and `All wallets` button opening `WalletsDrawer`. Zero `/settings` link.

- [ ] **Step 3: Verify TypeScript compilation**

Run: `cd frontend && npx tsc --noEmit`
Expected: Exit code 0.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/pages/Home.tsx frontend/src/components/dashboard/BalanceComponents.tsx
git commit -m "feat(frontend): rebuild Home dashboard into Bone White Editorial Bento"
```

---

### Task 6: Upgrade Core Hub Pages (`Invest`, `Save`, `Send`, `AIGuide`)

**Files:**
- Modify: `frontend/src/pages/Invest.tsx`
- Modify: `frontend/src/pages/Save.tsx`
- Modify: `frontend/src/pages/Send.tsx`
- Modify: `frontend/src/pages/AIGuide.tsx`

**Interfaces:**
- Consumes: `AppShell` from `@/components/layout/AppShell`; `fetchSunriseStocks` from `@/services/sunriseService`; `RWA_TOKENS` from `@/config/rwaTokens`; `formatApy`, `calculateYieldAmount` from `@/utils/yieldCalculations`; `usePrivy`, `useSigners` for inline `AIGuide` delegation card.
- Produces: Redesigned `/invest`, `/save`, `/send`, and `/ai-guide` pages in Bone White Editorial style.

- [ ] **Step 1: Redesign `frontend/src/pages/Invest.tsx`**

Wrap in `<AppShell subtitle="Global & African markets">`:
- Editorial header (`font-serif text-3xl sm:text-4xl font-normal`: `Invest`, muted 1-line subtitle).
- Clean `Tabs` (`US Stocks` | `African Markets`).
- **US Stocks tab:** Calls `fetchSunriseStocks()` (with clean `Skeleton` loading + search input filter), renders up to 8 featured/matching equities (icon/ticker badge, `displayName`, `symbol`, live `usdPrice` in `font-mono tabular-nums`, clicking row navigates to `/invest/us-stocks/${stock.address}`), and a clear CTA button `Browse all 190+ US stocks →` (`/invest/us-stocks`).
- **African Markets tab:** Renders live `RWA_TOKENS` cards (icon, name, symbol, category, minimum entry, click to `/invest/private-market/${token.id}`) + `View all African markets →` (`/invest/private-market`).

- [ ] **Step 2: Redesign `frontend/src/pages/Save.tsx`**

Wrap in `<AppShell subtitle="Dollar savings">`:
- Keep live Lulo `pool.getPools` fetch and interactive estimator state (`depositAmount`, `durationMonths`, `selectedPool`).
- Replace `"High-Yield DeFi Vaults"` badge with quiet `DOLLAR SAVINGS` kicker and `font-serif text-3xl sm:text-4xl font-normal` `Save & Earn` heading.
- Side-by-side Bone White cards with accurate liquidity copy:
  - **Standard** (`/save/regular`): live `regular.apy` in `font-mono tabular-nums text-3xl font-semibold`, badge `~24h cooldown`, plain description (`Higher yield on USD savings · withdrawals settle automatically after a 24-hour cooldown`).
  - **Shielded** (`/save/protected`): live `protectedPool.apy` in `font-mono tabular-nums text-3xl font-semibold`, badge `Instant access`, plain description (`Auto-protected against protocol risk · withdraw anytime with zero cooldown`).
- Restyle Yield Estimator in crisp Bone White card with `font-mono tabular-nums` projected earnings and zero dark-only color classes.

- [ ] **Step 3: Redesign `frontend/src/pages/Send.tsx`**

Wrap in `<AppShell subtitle="Move money" maxWidth="narrow">`:
- Editorial header (`font-serif text-3xl sm:text-4xl font-normal`: `Send & Cash Out`).
- 2 clean Bone White cards (removing giant watermark icons and `transition-all`):
  - **Cash out to bank** (`/send/bank`) — instant payout to your local bank account.
  - **Send to wallet** (`/send/wallet`) — transfer USDC across Solana and Arc.
- Quiet horizontal strip below linking to **Add Cash** (`/buy-usdc`) so deposits and withdrawals are symmetrically reachable.

- [ ] **Step 4: Redesign `frontend/src/pages/AIGuide.tsx`**

Dual-mode wrapper:
- If `usePrivy().authenticated`: render inside `<AppShell subtitle="AI Autopilot" maxWidth="narrow">`.
- If not authenticated: preserve `<Navigation />` + `<main>` + `<Footer />` so logged-out docs visitors aren't disrupted.
- Restyle in Bone White editorial typography (`font-serif text-3xl sm:text-4xl` title, clean live endpoint copy bar for `https://mcp.corre.bond`, tabbed `ChatGPT` / `Claude` / `Cursor` setup sections, crisp `bg-muted border-border text-foreground font-mono` code blocks).
- When logged in and `solWallet` needs delegation (`!solWallet.delegated`), show a calm inline **Authorize AI Agent** card at the top invoking `addSigners` with clear status feedback.

- [ ] **Step 5: Verify TypeScript compilation**

Run: `cd frontend && npx tsc --noEmit`
Expected: Exit code 0.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages/Invest.tsx frontend/src/pages/Save.tsx frontend/src/pages/Send.tsx frontend/src/pages/AIGuide.tsx
git commit -m "feat(frontend): redesign Invest, Save, Send, and AIGuide hubs in Bone White"
```

---

### Task 7: Wrap 12 Deep Subpages in `AppShell` & Bone White Light Contrast Sweep

**Files:**
- Modify (Batch A): `frontend/src/pages/InvestUSStocks.tsx`, `frontend/src/pages/InvestStockDetails.tsx`, `frontend/src/pages/InvestPrivateMarket.tsx`, `frontend/src/pages/InvestPrivateMarketDetails.tsx`, `frontend/src/pages/Referrals.tsx`
- Modify (Batch B): `frontend/src/pages/SaveRegular.tsx`, `frontend/src/pages/SaveProtected.tsx`, `frontend/src/pages/SendWallet.tsx`, `frontend/src/pages/SendBank.tsx`, `frontend/src/pages/SendBankAfrica.tsx`, `frontend/src/pages/BuyUSDC.tsx`, `frontend/src/pages/BuyUSDCNaira.tsx`

**Interfaces:**
- Consumes: `AppShell` from `@/components/layout/AppShell`.
- Produces: All 12 deep-flow subpages wrapped in `AppShell`, preserving parent-hub back navigation, MCP query-param handling, and WCAG AA legibility in both Bone White Light and Dark modes.

- [ ] **Step 1: Wrap Batch A subpages (`Invest*` + `Referrals`) in `AppShell` and clean dark-only classes**

For `InvestUSStocks.tsx`, `InvestStockDetails.tsx`, `InvestPrivateMarket.tsx`, `InvestPrivateMarketDetails.tsx`, and `Referrals.tsx`:
- Replace `<Navigation />` and outer `min-h-screen bg-background ...` + `py-24` padding with `<AppShell subtitle="..." maxWidth="...">`.
- Keep each page's `← Back` navigation to its parent hub (`/invest`, `/invest/us-stocks`, `/invest/private-market`, `/home`) and preserve all `?amount=` / `?shares=` / `?action=` query param handling.
- In `Referrals.tsx`: if `ready && !authenticated`, render a clean signed-out prompt inside `AppShell` instead of spinning indefinitely.
- Audit and replace any dark-only text/background classes (`text-white` on `bg-card`/`bg-background`, `bg-black/40`, `bg-slate-900`, bare `text-amber-400`/`text-purple-400`/`text-emerald-400` without light-mode `*-700` counterpart).

- [ ] **Step 2: Wrap Batch B subpages (`Save*`, `Send*`, `BuyUSDC*`) in `AppShell` and clean dark-only classes**

For `SaveRegular.tsx`, `SaveProtected.tsx`, `SendWallet.tsx`, `SendBank.tsx`, `SendBankAfrica.tsx`, `BuyUSDC.tsx`, and `BuyUSDCNaira.tsx`:
- Replace `<Navigation />` and outer `min-h-screen bg-background ...` + `py-24` padding with `<AppShell subtitle="..." maxWidth="...">`.
- Keep parent-hub back navigation and all Lulo, Privy, Solana/Arc transfer, and PAJ Ramp logic untouched.
- Standardize Shielded vault copy in `SaveProtected.tsx` if any label conflicts with `Save.tsx`.
- Audit and fix any dark-only text/background/glow classes so light mode has full AA contrast on cards, inputs, badges, and status callouts.

- [ ] **Step 3: Run contrast-hazard & shell-wrapping grep check (Review Focus #5)**

Run:
```bash
git grep -n "<Navigation" frontend/src/pages/
git grep -n "bg-black/\|bg-slate-9\|text-purple-400\|text-cyan-400\|py-24" frontend/src/pages/Home.tsx frontend/src/pages/Invest*.tsx frontend/src/pages/Save*.tsx frontend/src/pages/Send*.tsx frontend/src/pages/BuyUSDC*.tsx frontend/src/pages/Referrals.tsx
```
Expected:
- Only public/dual-mode pages (`Index.tsx`, `About.tsx`, `Terms.tsx`, `Privacy.tsx`, `Disclaimer.tsx`, `AIGuide.tsx`) reference `<Navigation`.
- Zero unguarded dark-only backgrounds/text or leftover `py-24` fixed-nav offsets across logged-in pages (any intentional dark-variant class must be paired with `dark:`).

- [ ] **Step 4: Run full unit tests, TypeScript check, and production Vite build**

Run:
```bash
node --experimental-strip-types --test frontend/src/utils/portfolioMath.test.ts
cd frontend && npx tsc --noEmit && npm run build
```
Expected: All unit tests PASS, `tsc --noEmit` exits 0, and `vite build` completes with exit code 0.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/
git commit -m "feat(frontend): wrap all logged-in subpages in AppShell and polish Bone White Light contrast"
```
