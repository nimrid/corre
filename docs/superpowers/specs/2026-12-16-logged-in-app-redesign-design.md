# Corre Logged-In App Redesign — Design Specification (Pass 1)

**Date:** 2026-12-16  
**Brand System:** [brand.md](../../../brand.md) — **Bone White** (Light default + Dark toggle), **Instrument Serif + Inter + JetBrains Mono**, restrained Bone White gradients  
**Status:** Approved

---

## 1. Intent & Why

Corre’s product already delivers a compelling Gen Z wealth experience — US stocks (Sunrise), African private-market RWAs (GetEquity / Dangote Refinery), high-yield USDC savings (Lulo), instant local-bank on/off-ramps (PAJ Ramp), and AI execution via ChatGPT/Claude MCP.

However, the current logged-in UI still looks and behaves like a 2022 dark-only DeFi prototype:
- A website-style top header (`Dashboard · Community · Invite Frens · Logout` plus a pulsing red `Authorize Agent` button) instead of an app navigation shell.
- Crypto plumbing (truncated wallet addresses and Solana/Arc toggles) dominates the dashboard hero while the user’s actual US & African stock holdings are collapsed behind a `"View"` toggle.
- Sparse 2-card intermediary pages (`/invest`, `/send`) add extra clicks without previewing live content.
- Dark-only glassmorphism (`.glass-card`, purple/blue neon glow orbs in `MCPAgentBanner`, washed-out `text-purple-400` / `bg-amber-500/10` pills) clashes with the new **Bone White Light** brand identity.

This redesign transforms the logged-in Corre experience into a modern, Gen Z–ready **Editorial Wealth App** — positioning Corre as *"own US stocks, African private markets, and high-yield dollars in one app, with an AI co-pilot that runs your money on autopilot."*

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals (Pass 1)
1. **Default to Bone White Light** (`#FAF8F5` paper, `#FFFFFF` cards, `#402E25` espresso ink, `#15100E` foreground) with a seamless **Light / Dark mode toggle** powered by `next-themes` (already installed).
2. **Introduce a cohesive `AppShell`** for all logged-in routes: slim persistent left sidebar on desktop (`md+`), thumb-zone **5-tab bottom bar** on mobile (`< md`), and a quiet top utility bar (theme toggle, Wallets sheet/drawer, calm AI authorization status, account menu).
3. **Rebuild the Dashboard (`Home`) into an Editorial Bento** that leads with unified **Total Portfolio** value (Cash + Dollar Savings + US Stocks + African Private Markets), always-visible **Your Holdings**, crisp **Recent Activity**, a clean **AI Autopilot (MCP)** card, and a compact **Available Cash** card.
4. **Upgrade Core Hub Screens** (`Invest`, `Save`, `Send`, `AIGuide`) to match Bone White Editorial craft and remove friction.
5. **Wrap all existing deep-flow subpages inside `AppShell`** and eliminate broken dark-only styling (glass blurs, neon glows, low-contrast light-mode text) so the entire logged-in app feels unified from day one.
6. **Preserve 100% of existing business logic** — Privy embedded wallets & signer delegation, Solana/Arc RPC proxies, Sunrise stock catalog/trading, GetEquity RWA holdings, Lulo vaults, PAJ Ramp sessions/offramps, and transaction history queries.

### Non-Goals (Deferred to Pass 2+)
- Redesigning public marketing/legal pages (`Index`, `About`, `Terms`, `Privacy`, `Disclaimer`, `Login`).
- Building a brand-new in-app conversational AI execution backend (AI execution continues to run via ChatGPT/Claude MCP and Privy signer delegation).
- Deep layout rewrites of individual trade/vault/bank subpages (`InvestStockDetails`, `InvestPrivateMarketDetails`, `SaveRegular`, `SaveProtected`, `SendBankAfrica`, `SendWallet`, `BuyUSDC`, `BuyUSDCNaira`, `Referrals`) beyond wrapping them in `AppShell` and fixing light-mode contrast/token issues.
- Adding new backend API endpoints or modifying database schemas.

### Anti-Goals (Failure Conditions)
- **No 2022 crypto jargon on primary consumer screens:** Avoid leading with "DeFi", "SPL", "Solana vs Arc", or raw wallet addresses in hero cards. Keep crypto details inside the Wallets drawer or expandable transaction receipts.
- **No dark-mode neon remnants:** Zero purple/blue blur orbs, zero cyan glows, zero invisible white-on-bone text in light mode.
- **No broken mobile ergonomics:** Bottom tab bar must respect safe-area insets and never obscure page content or primary CTAs at the bottom of scroll containers.
- **No dead links:** Remove broken `/settings` links that currently 404 in `Home.tsx`.

---

## 3. Constraints

- **Frontend Stack:** Vite + React 18 + TypeScript + Tailwind CSS v3 + shadcn/ui + React Router v6 + TanStack React Query + `next-themes` + `lucide-react`.
- **Brand Tokens:** Strictly follow [brand.md](../../../brand.md). All color tokens live in `frontend/src/index.css` as Tailwind v3 HSL channels (`:root` light, `.dark` dark) plus `--gradient-bg` (`bg-brand-bg`) and `--gradient-accent` (`bg-brand-accent`).
- **Typography Rules:**
  - `font-serif` (`Instrument Serif`) for hero/editorial section headings only.
  - `font-sans` (`Inter`) for UI chrome, nav, buttons, and body copy.
  - `font-mono tabular-nums` (`JetBrains Mono`) for all currency totals, share counts, APYs, P&L percentages, and wallet addresses.
- **Auth & Wallet Hooks:** Must preserve `usePrivy`, `useWallets` (EVM & Solana), `useSigners` (`addSigners` for Privy agent delegation), `usePajSession`, `useTransactionHistory`, and `useSessionMonitor`.
- **Route Compatibility:** Keep all existing React Router URLs (`/home`, `/invest`, `/invest/us-stocks`, `/invest/private-market`, `/save`, `/save/regular`, `/save/protected`, `/send`, `/send/wallet`, `/send/bank`, `/send/bank/africa`, `/buy-usdc`, `/buy-usdc/naira`, `/ai-guide`, `/referrals`) working with zero breaking URL changes.

---

## 4. Approaches Considered

### Architectural Approaches
1. **Approach A — Editorial Wealth App Shell *(Selected)***
   - Slim desktop sidebar + mobile 5-tab bottom bar (`Home · Invest · Save · Send · AI`), quiet top utility bar, responsive multi-column editorial workspace.
   - *Trade-off:* Touches the shared shell and all primary hubs, but scales seamlessly across desktop and mobile without wasting desktop real estate.
2. **Approach B — Mobile-First Card Stack ("Pocket Money App")**
   - Single `max-w-xl` column on all viewports with a floating bottom pill bar.
   - *Trade-off:* Fast to build for mobile, but feels cramped and underutilized on desktop trading/savings views.
3. **Approach C — AI-First Split Workspace ("Co-Pilot + Portfolio")**
   - Permanent right-hand AI chat rail on desktop alongside portfolio views.
   - *Trade-off:* Strong AI framing, but overpromises an in-app chat-to-execute engine that currently lives in external ChatGPT/Claude MCP.

### Dashboard Layout Variants (Visual Companion Mockups)
Within Approach A, two Bone White Light dashboard layouts were compared interactively in desktop & mobile (390px) viewports:
1. **Option 1 — Editorial Bento *(Selected)***: Boxed warm-paper (`bg-brand-bg`) portfolio hero at top + 2-column bento below (Holdings & Activity on left; AI Autopilot & Available Cash on right).
2. **Option 2 — Editorial Ledger**: Open borderless header + allocation bar + 3-pillar summary strip + single full-width tabbed ledger.

**Why Approach A · Option 1 + Pass 1 Scope:** Keeps Holdings permanently visible on the left, gives AI Autopilot a calm, dedicated home on the right without cluttering the portfolio flow, delivers native mobile ergonomics via the 5-tab bar, and ships cleanly in Pass 1 without stalling on full rewrites of every deep trade/bank subpage.

---

## 5. Detailed Design (Pass 1)

### 5.1 Theme Provider & Surface Primitives
- **Mount `ThemeProvider`** from `next-themes` in `frontend/src/App.tsx`:
  - `attribute="class"`, `defaultTheme="light"`, `enableSystem={false}`, `storageKey="corre-theme"`.
  - Guarantees every user lands in **Bone White Light** by default while persisting manual Light/Dark switching.
- **Update `.glass-card` utility in `frontend/src/index.css`:**
  - Replace the dark-era translucent blur (`bg-card/40 backdrop-blur-xl border-border/50`) with clean Bone White card styling (`bg-card border border-border shadow-sm`) so even legacy subpages still referencing `.glass-card` immediately snap to crisp elevated cards in both Light and Dark mode.
- **Semantic Market Delta Tokens (builder call):**
  - Use clean WCAG AA–compliant green/red classes for market P&L (`text-emerald-700 dark:text-emerald-400`, `bg-emerald-500/10` for positive; `text-destructive` for negative) strictly on numerical deltas and live status dots.

### 5.2 Shared Logged-In Shell (`frontend/src/components/layout/AppShell.tsx`)
Replaces `<Navigation />` on all logged-in app routes.

- **Desktop Left Sidebar (`hidden md:flex`, width `224px`–`240px`, sticky full height, `bg-background border-r border-border`):**
  - **Brand mark:** Corre logo + `Corre` wordmark in `font-serif text-2xl` (links to `/home`), subtle neutral `Beta` tag (remove dark-era `bg-amber-500/10 text-amber-400`).
  - **Primary Nav Items (5):**
    1. `Home` → `/home` (active on `/home`)
    2. `Invest` → `/invest` (active on `/invest*`)
    3. `Save & Earn` → `/save` (active on `/save*`)
    4. `Send & Cash Out` → `/send` (active on `/send*`, `/buy-usdc*`)
    5. `AI Autopilot` → `/ai-guide` (active on `/ai-guide`)
  - **Active state:** Elevated `bg-card border border-border text-foreground font-semibold shadow-xs`; inactive `text-muted-foreground hover:text-foreground hover:bg-muted/60`.
  - **Sidebar Footer:** Compact `Invite friends` card linking to `/referrals` + subtle `Community` external link (Telegram).
- **Top Utility Bar (sticky, `h-14` / `56px`, `bg-background/90 backdrop-blur-sm border-b border-border`):**
  - **Left:** Mobile brand logo (`md:hidden`) or contextual page/greeting subtitle (`hidden md:block`, e.g., page title or `"Markets open 24/7"` on `/home`).
  - **Right Controls:**
    1. **AI Status / Authorize Pill:**
       - Uses the same Privy `solWallet` delegation check currently in `Navigation.tsx` (`!solWallet.delegated`).
       - If delegation is needed: calm outlined pill (`Authorize AI`) that invokes `addSigners` with loading state and toast feedback — **no pulsing red destructive button**.
       - If delegated: quiet `● AI Ready` pill linking to `/ai-guide`.
    2. **Wallets Button:** Opens the **Wallets Sheet/Drawer** (Radix `Sheet` or `Dialog`) showing the user's Solana & Arc embedded/linked addresses, network pills, individual USDC balances, Copy button, and QR dialog — keeping raw crypto details 1 click away from any screen without cluttering the main canvas.
    3. **Theme Toggle:** Sun/Moon icon button (`useTheme()` from `next-themes`) switching between Bone White Light and Dark.
    4. **Account Menu (Dropdown):** Shows user email/name initials avatar, quick links (`Invite friends`, `Community`), and `Log out`.
- **Mobile Bottom Tab Bar (`fixed bottom-0 inset-x-0 z-40 md:hidden`, `bg-card/95 backdrop-blur-md border-t border-border`, `pb-[env(safe-area-inset-bottom)]`):**
  - 5 thumb-zone tabs: **Home · Invest · Save · Send · AI** with icon + 10px label and solid primary active indicator.
  - Main content container adds `pb-24 md:pb-10` so bottom CTAs and lists never sit behind the tab bar.
- **Unauthenticated Behavior & MCP Deep-Link Preservation *(Design Call)*:**
  - `AppShell` does **not** hard-redirect unauthenticated visitors globally. Only `Home.tsx` (`/home`) redirects `!authenticated` to `/` (matching current behavior); deep-linked trade and vault routes (`/invest/us-stocks/:mint?amount=...`, `/invest/private-market/:id?amount=...`, `/save/regular?amount=...`, `/save/protected?amount=...`, plus `/invest`, `/save`, `/send`, `/referrals`) remain accessible while signed out so ChatGPT/Claude MCP deep links preserve their route and query parameters.
  - When `ready && !authenticated`, `AppShell`'s top utility bar replaces the `AI Status`, `Wallets`, and `Account` controls with a clean `Log in` button (triggering Privy `login()` in place without losing the URL).
  - `AIGuide.tsx` checks `usePrivy().authenticated`: if authenticated, renders inside `AppShell`; if logged out, preserves `<Navigation />` + `<Footer />` so public docs links continue working.

### 5.3 Dashboard Redesign (`frontend/src/pages/Home.tsx` — Editorial Bento)
Preserves all existing Privy sync (`/users/upsert`), PAJ session, `useTransactionHistory`, Sunrise catalog, and GetEquity RWA fetching logic, and introduces a shared React Query portfolio balance hook feeding the Hero, Available Cash card, and `WalletsDrawer` (eliminating duplicate RPC fan-out).

- **Multi-Wallet Balance Scope *(Design Call)*:**
  - **Available Cash** aggregates **deduplicated** USDC balances across all connected + linked **Solana** wallets (`fetchSolanaUsdcBalance`) and **Arc** wallets (`getArcPublicClient().getBalance()`), fixing today's double-counting bug and missing Arc USDC. Legacy Base (`chainId: 8453`) ERC-20 balance fetching is removed from `TotalBalance` since Arc is the active secondary network.
- **Savings & Pending Cooldown Inclusion *(Design Call)*:**
  - Non-blocking Lulo fetch (`GET https://api.lulo.fi/v1/account.getAccount?owner=<primarySolanaAddress>` when `VITE_LULO_API_KEY` is configured) retrieves both Standard (`maxWithdrawable.regular[USDC_MINT]`) and Shielded (`pusdUsdBalance` / `maxWithdrawable.protected[USDC_MINT]`) deposited balances.
  - Also fetches pending ~24h Standard withdrawal cooldowns (reusing the existing pending-withdrawal query from `SaveRegular.tsx`) so funds in flight during cooldown **remain counted in Total Portfolio** and show a quiet `"Pending withdrawal"` sublabel on the Standard Savings row instead of temporarily vanishing for 24 hours. Failures in either savings query degrade gracefully to `$0` without blocking Cash or Holdings.

1. **Top Hero Card — Total Portfolio (`bg-brand-bg border border-border rounded-2xl p-6 sm:p-8`):**
   - **Label:** Uppercase tracked kicker `TOTAL PORTFOLIO`.
   - **Primary Value:** Unified USD total in `font-mono tabular-nums text-3xl sm:text-4xl font-semibold tracking-tight`:
     - Sums: **Available Cash** (all deduplicated Solana + Arc USDC) + **Dollar Savings** (Standard + Shielded + any pending cooldown withdrawals) + **Holdings** (US Stocks USD value + African Private Markets USD value).
     - Displays clean skeleton placeholders while initial balances load (never flashing `NaN` or raw `-` when partial data is ready).
   - **Breakdown Sub-line:** Plain-English inline summary in `text-xs text-muted-foreground font-mono tabular-nums`: e.g. `$1,060.00 Cash · $3,150.00 Savings · $6,433.50 US Stocks · $1,840.00 African Markets` (omitting zero buckets or showing `$0.00` cleanly when all empty).
   - **4-Pill Action Strip:**
     - `+ Add Cash` (primary solid pill → `/buy-usdc`)
     - `Invest` (secondary pill → `/invest`)
     - `Save` (secondary pill → `/save`)
     - `Cash Out` (secondary pill → `/send/bank`)
2. **2-Column Editorial Bento (`grid grid-cols-1 lg:grid-cols-12 gap-6` — 7/5 or 8/4 split):**
   - **Left Column (`lg:col-span-7` or `8`, stacked):**
     - **Your Holdings Card (`bg-card border border-border rounded-2xl p-6`):**
       - Header: `Your holdings` (`font-serif text-2xl font-normal`) + manual refresh icon + `Explore markets →` link (`/invest`).
       - **Always expanded by default** (removes the `stocksOpen` collapse gate; `fetchStocks()` runs automatically once `primarySolanaAddress` resolves).
       - Displays unified rows for:
         1. **US Stock positions** (Sunrise & legacy tokens with `amount > 0`) — clicking navigates to `/invest/us-stocks/:mint`.
         2. **African Private Market positions** (GetEquity RWAs with `amount > 0`) — clicking navigates to `/invest/private-market/:id`.
         3. **Dollar Savings positions** (Standard and/or Shielded Lulo deposits or pending cooldowns if `> 0`) — clicking navigates to `/save/regular` or `/save/protected`.
       - Each row shows: clean ticker/icon badge, asset name + plain-English sublabel (`US Stock · 31.42 shares` / `African Private Market · 480 units` / `Dollar Savings · Shielded` / `Dollar Savings · Standard (24h cooldown)`), right-aligned `font-mono tabular-nums` USD value + share/pending sub-value.
       - **Empty state:** Warm, editorial invite card (*"Put your dollars to work — own US stocks, African ventures, or earn daily yield"*) with quick links to `/invest` and `/save`.
     - **Recent Activity Card (`frontend/src/components/dashboard/TransactionHistory.tsx`):**
       - Header: `Recent activity` (`font-serif text-2xl font-normal`) + clean filter pills (`All · Trades · Savings · Transfers · Bank`) so users can scan mixed history effortlessly.
       - Typographic ledger rows with plain-English titles (`Bought NVDA`, `Dollar Savings Deposit`, `Bank Cash-Out`), timestamp, right-aligned `font-mono tabular-nums` signed amount, and subtle explorer receipt icon when `txSignature` exists.
       - Default view shows the latest 8–10 entries with a `"Show all"` toggle to keep the bento tight.
   - **Right Column (`lg:col-span-5` or `4`, stacked):**
     - **AI Autopilot Card (`frontend/src/components/MCPAgentBanner.tsx`):**
       - Redesigned in Bone White (`bg-brand-bg border border-border rounded-2xl p-6`) — **all purple/blue neon blur orbs and rainbow gradients removed**.
       - Editorial kicker `AI AUTOPILOT · MCP`, `font-serif text-2xl` heading (*"Run Corre inside ChatGPT & Claude"*), concise 2-line plain-English description, and two clean pills: `Connect Assistant` (opens existing Quick Connect modal, styled in Bone White) and `Setup Guide` (`/ai-guide`).
     - **Available Cash Card (`bg-card border border-border rounded-2xl p-6`):**
       - Header: `Available cash` kicker + subtle `Solana · Arc` network toggle pill.
       - Shows the active network’s spendable USDC total (across deduplicated wallets on that network) in `font-mono tabular-nums text-2xl font-semibold`, helper copy (*"Ready to invest or cash out to bank"*), and a clean bottom strip with the primary truncated address (`font-mono`, plus `+N more` badge if the user has multiple wallets on that network), Copy button, QR dialog trigger, and `"All wallets"` button (opens the Shell Wallets drawer).
       - Removes the broken `/settings` `"Add a wallet"` button.

### 5.4 Core Hub Pages (Redesigned in Pass 1)
All 4 hubs render inside `AppShell` with consistent page headers (`font-serif text-3xl sm:text-4xl font-normal` title + 1-line muted subtitle, no redundant `← Back` links since `AppShell` provides persistent navigation).

1. **`Invest` (`frontend/src/pages/Invest.tsx`):**
   - Replaces the sparse 2-card router with an editorial **Markets Hub**:
   - Segmented tabs (`US Stocks` | `African Markets`) using crisp Bone White pill/underline styling.
   - **US Stocks tab:** Fetches the live Sunrise catalog (`fetchSunriseStocks()`) and renders a clean searchable preview grid/list of top US equities (ticker, name, live USD price in `font-mono tabular-nums`, quick trade click straight to `/invest/us-stocks/:mint`) + `"Browse all 190+ US stocks →"` CTA to `/invest/us-stocks`.
   - **African Markets tab:** Renders the live `RWA_TOKENS` cards (name, symbol, category, minimum entry, click straight to `/invest/private-market/:id`) + `"View all African markets →"` CTA to `/invest/private-market`.
2. **`Save` (`frontend/src/pages/Save.tsx`):**
   - Keeps live Lulo `pool.getPools` fetch and interactive yield estimator (`depositAmount`, `durationMonths`, `selectedPool`), restyled in Bone White:
   - Drop `"High-Yield DeFi Vaults"` badge → `"Dollar Savings"` kicker.
   - Standardize vault naming on **Standard** and **Shielded** *(Design Call — matches existing `Save.tsx` and `TransactionHistory.tsx` terminology)* with accurate liquidity facts matching the real Lulo flows:
     - **Standard** (`/save/regular`): higher APY, **~24-hour withdrawal cooldown** (auto-claimed into wallet).
     - **Shielded** (`/save/protected`): auto-protected against protocol risk, **instant withdrawals anytime**.
   - Clean side-by-side comparison cards with large `font-mono tabular-nums` APYs and crisp click-through to `/save/regular` and `/save/protected`.
   - Clean Bone White **Yield Estimator** card with `font-mono` projected earnings and zero dark-mode hardcoded colors.
3. **`Send` (`frontend/src/pages/Send.tsx`):**
   - Clean Bone White **Send & Cash Out** hub with 2 primary editorial cards (`Cash out to bank` → `/send/bank` and `Send to wallet` → `/send/wallet`) plus a quiet quick-link banner for **Add Cash (`Buy USDC`)** → `/buy-usdc` so all money-movement entry points live together cleanly.
4. **`AIGuide` (`frontend/src/pages/AIGuide.tsx`):**
   - Renders inside `AppShell` when authenticated (or `<Navigation />` + `<Footer />` when logged out).
   - Restyled in Bone White editorial typography: `Instrument Serif` headline, clean live endpoint copy bar (`https://mcp.corre.bond`), tabbed ChatGPT / Claude / Cursor setup steps, high-contrast code blocks (`bg-muted border-border text-foreground`), and an inline **Authorize AI Agent** status card if the user is logged in and hasn't delegated yet.

### 5.5 Deep Subpage Shell Wrapping & Bone White Light Polish Pass
Every remaining logged-in subpage swaps `<Navigation />` for `<AppShell>` (preserving its page-level back button to its parent hub, e.g., `← Back to Invest`, and removing `py-24` fixed-navbar padding hacks where `AppShell` handles content padding):
- `InvestUSStocks.tsx`
- `InvestStockDetails.tsx`
- `InvestPrivateMarket.tsx`
- `InvestPrivateMarketDetails.tsx`
- `SaveRegular.tsx`
- `SaveProtected.tsx`
- `SendWallet.tsx`
- `SendBank.tsx`
- `SendBankAfrica.tsx`
- `BuyUSDC.tsx`
- `BuyUSDCNaira.tsx`
- `Referrals.tsx`

**Mandatory visual hygiene sweep across these 12 subpages:**
- Verify every page renders legibly in **Bone White Light** (`#FAF8F5`) and **Bone White Dark** (`#090705`).
- Replace broken dark-only text/surface classes (`text-white` on `bg-card`/`bg-background`, `bg-black/40`, `bg-slate-900`, `text-purple-400`/`text-amber-400` low-contrast light-mode text, neon cyan/purple shadows) with semantic shadcn tokens (`text-foreground`, `text-muted-foreground`, `bg-card`, `bg-muted`, `border-border`) and AA-safe semantic delta colors.
- Ensure financial totals and inputs use `font-mono tabular-nums` where appropriate.

### 5.6 Repository Hygiene
- Add `.brand-preview/` and `.superpowers/` to `.gitignore` so local design picker/brainstorm artifacts are never accidentally committed.

---

## 6. Decisions Left to the Builder

- Exact Lucide icon selection for the 5 nav tabs, action pills, and activity rows.
- Internal component decomposition for `AppShell` (e.g., `Sidebar`, `TopUtilityBar`, `MobileBottomNav`, `WalletsDrawer`) and `Home` bento subcomponents.
- Exact skeleton loading shapes and micro-transition timings (`transition-colors`, `transition-opacity` — never `transition-all`).
- Shared helper extraction for Lulo savings balance fetching so `Home`, `SaveRegular`, and `SaveProtected` don't duplicate fetch logic unnecessarily (while keeping each vault page's behavior intact).
- Exact Tailwind spacing/breakpoint polish within the defined `AppShell` + Editorial Bento structure.

