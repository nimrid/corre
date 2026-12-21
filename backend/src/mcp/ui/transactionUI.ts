/**
 * MCP Apps UI Module — Transaction Approval Iframe
 *
 * Generates self-contained HTML that renders inside a sandboxed iframe
 * within Claude/ChatGPT via the MCP Apps (io.modelcontextprotocol/ui) extension
 * and ChatGPT Apps SDK (window.openai).
 *
 * Two modes:
 * 1. In-Chat Confirm — canExecuteInChat: true → "Confirm Transaction" button
 *    triggers execute_transaction via window.openai.callTool or postMessage
 * 2. Deep-Link Fallback — canExecuteInChat: false → "Approve in Corre" button
 *    opens the Corre web app at the checkoutUrl
 *
 * Also handles authorization_required, authentication_required,
 * transaction_executed, and transaction_failed states.
 */

export function getTransactionUIHTML(appBaseUrl?: string): string {
  const baseUrl = (appBaseUrl || "http://localhost:8080").replace(/\/+$/, "");
  const safeBaseUrlJson = JSON.stringify(baseUrl).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<title>Corre Transaction</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap">
<style>
  :root {
    color-scheme: light dark;
    --bg: #FAF8F5;
    --card: #FFFFFF;
    --surface: #F3EFE9;
    --fg: #15100E;
    --muted: #6E655E;
    --primary: #402E25;
    --primary-fg: #FAF8F5;
    --border: #E5DFD7;
    --emerald: #047857;
    --emerald-bg: rgba(4, 120, 87, 0.08);
    --amber: #B45309;
    --amber-bg: rgba(180, 83, 9, 0.08);
    --red: #B91C1C;
    --red-bg: rgba(185, 28, 28, 0.08);
    --shadow: 0 1px 2px rgba(21, 16, 14, 0.04), 0 10px 28px rgba(21, 16, 14, 0.06);
  }

  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #090705;
      --card: #14110E;
      --surface: #1E1915;
      --fg: #F4F1ED;
      --muted: #9E958C;
      --primary: #E1D6C6;
      --primary-fg: #15100E;
      --border: #2B241E;
      --emerald: #34D399;
      --emerald-bg: rgba(52, 211, 153, 0.12);
      --amber: #FBBF24;
      --amber-bg: rgba(251, 191, 36, 0.12);
      --red: #F87171;
      --red-bg: rgba(248, 113, 113, 0.12);
      --shadow: 0 1px 2px rgba(0, 0, 0, 0.25), 0 12px 32px rgba(0, 0, 0, 0.45);
    }
  }

  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  body {
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    background: var(--bg);
    color: var(--fg);
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 12px;
    -webkit-font-smoothing: antialiased;
  }

  .tx-card {
    width: 100%;
    max-width: 392px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 20px;
    overflow: hidden;
    box-shadow: var(--shadow);
  }

  .tx-header {
    background: var(--card);
    padding: 16px 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border-bottom: 1px solid var(--border);
  }

  .tx-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .tx-logo-svg {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    color: var(--primary);
  }

  .tx-brand-text {
    min-width: 0;
  }

  .tx-brand-text h2 {
    font-family: 'Instrument Serif', Georgia, serif;
    font-size: 20px;
    font-weight: 400;
    color: var(--fg);
    letter-spacing: -0.01em;
    line-height: 1.1;
  }

  .tx-brand-text .tx-subtitle {
    font-size: 11px;
    color: var(--muted);
    margin-top: 2px;
    letter-spacing: 0.01em;
  }

  .tx-badge-type {
    padding: 4px 10px;
    border-radius: 9999px;
    font-size: 11px;
    font-weight: 500;
    background: var(--surface);
    color: var(--fg);
    border: 1px solid var(--border);
    flex-shrink: 0;
  }

  .tx-badge-type.success {
    background: var(--emerald-bg);
    color: var(--emerald);
    border-color: transparent;
  }

  .tx-badge-type.warn {
    background: var(--amber-bg);
    color: var(--amber);
    border-color: transparent;
  }

  .tx-badge-type.error {
    background: var(--red-bg);
    color: var(--red);
    border-color: transparent;
  }

  .tx-body {
    padding: 20px;
  }

  .tx-amount-hero {
    text-align: center;
    padding: 6px 0 18px;
  }

  .tx-amount-hero .amount {
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 30px;
    font-weight: 600;
    color: var(--fg);
    letter-spacing: -0.03em;
    line-height: 1.15;
  }

  .tx-amount-hero .subamount {
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 12px;
    color: var(--muted);
    font-weight: 500;
    margin-top: 6px;
  }

  .tx-details-box {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 4px 14px;
  }

  .tx-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 10px 0;
    border-bottom: 1px solid var(--border);
  }

  .tx-row:last-child {
    border-bottom: none;
  }

  .tx-label {
    font-size: 12px;
    color: var(--muted);
    font-weight: 500;
  }

  .tx-val {
    font-size: 13px;
    color: var(--fg);
    font-weight: 500;
    text-align: right;
  }

  .tx-val.highlight {
    color: var(--emerald);
  }

  .tx-val.mono {
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 12px;
    color: var(--fg);
  }

  .tx-footer {
    padding: 0 20px 20px;
  }

  .tx-btn {
    width: 100%;
    padding: 13px 20px;
    border-radius: 9999px;
    background: var(--primary);
    color: var(--primary-fg);
    font-family: inherit;
    font-size: 14px;
    font-weight: 600;
    text-align: center;
    text-decoration: none;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    transition: opacity 0.18s ease, transform 0.18s ease, background-color 0.18s ease;
    cursor: pointer;
    border: 1px solid transparent;
    outline: none;
  }

  .tx-btn:hover {
    opacity: 0.9;
    transform: translateY(-1px);
  }

  .tx-btn:active {
    transform: translateY(0);
  }

  .tx-btn:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }

  .tx-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
    transform: none;
  }

  .tx-btn-secondary {
    background: transparent;
    color: var(--fg);
    border: 1px solid var(--border);
    margin-top: 8px;
  }

  .tx-btn-secondary:hover {
    background: var(--surface);
    opacity: 1;
  }

  .tx-sec {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font-size: 11px;
    color: var(--muted);
    margin-top: 12px;
  }

  .tx-loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 44px 20px;
    gap: 14px;
  }

  .tx-loading-text {
    font-size: 13px;
    color: var(--muted);
  }

  .tx-spinner {
    width: 26px;
    height: 26px;
    border: 2px solid var(--border);
    border-top-color: var(--primary);
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }

  /* Result, Signing, and Auth states */
  .tx-result {
    text-align: center;
    padding: 28px 20px;
  }

  .tx-icon-badge {
    width: 48px;
    height: 48px;
    border-radius: 9999px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 14px;
    background: var(--surface);
    color: var(--fg);
    border: 1px solid var(--border);
  }

  .tx-icon-badge.success {
    background: var(--emerald-bg);
    color: var(--emerald);
    border-color: transparent;
  }

  .tx-icon-badge.warn {
    background: var(--amber-bg);
    color: var(--amber);
    border-color: transparent;
  }

  .tx-icon-badge.error {
    background: var(--red-bg);
    color: var(--red);
    border-color: transparent;
  }

  .tx-hero-heading {
    font-family: 'Instrument Serif', Georgia, serif;
    font-size: 24px;
    font-weight: 400;
    color: var(--fg);
    line-height: 1.15;
    margin-bottom: 8px;
  }

  .tx-result-msg {
    font-size: 13px;
    color: var(--muted);
    line-height: 1.55;
    word-break: break-word;
  }

  .tx-result-sig {
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 12px;
    color: var(--fg);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 9999px;
    display: inline-block;
    padding: 5px 12px;
    margin-top: 8px;
  }

  .tx-result-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    margin-top: 16px;
    padding: 10px 20px;
    border-radius: 9999px;
    background: transparent;
    color: var(--fg);
    font-size: 13px;
    font-weight: 500;
    text-decoration: none;
    border: 1px solid var(--border);
    transition: background-color 0.18s ease;
  }

  .tx-result-link:hover {
    background: var(--surface);
  }

  .tx-signing-status {
    text-align: center;
    padding: 32px 20px;
  }

  .tx-signing-status .tx-spinner {
    margin: 0 auto 14px;
  }

  .tx-signing-sub {
    font-size: 12px;
    color: var(--muted);
    animation: pulse 1.6s ease-in-out infinite;
  }

  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
</style>
</head>
<body>

<div class="tx-card" id="txCard">
  <div class="tx-loading" id="txLoading">
    <div class="tx-spinner"></div>
    <div class="tx-loading-text" id="statusText">Preparing Corre transaction...</div>
  </div>
</div>

<script>
(function() {
  'use strict';

  var APP_BASE_URL = ${safeBaseUrlJson};
  var LOGO_SVG = '<svg class="tx-logo-svg" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polygon points="32,24 64,24 80,44 64,64 32,64 16,44" fill="currentColor"/><polygon points="42,43 78,43 60,76" fill="var(--card)" stroke="currentColor" stroke-width="4.5" stroke-linejoin="round"/></svg>';
  var CHECK_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  var ERROR_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>';
  var LOCK_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  var LOCK_HERO_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  var SHIELD_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>';
  var CLOCK_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>';
  var ARROW_UP_RIGHT_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>';

  var isRendered = false;
  var currentTxData = null;
  var activeExecRequestId = null;
  var execTimeoutId = null;

  var TX_TITLES = {
    onramp_order_prepared: { title: 'Buy USDC', badge: 'Onramp' },
    offramp_order_prepared: { title: 'Withdraw Funds', badge: 'Offramp' },
    transfer_prepared: { title: 'Send USDC', badge: 'Transfer' },
    buy_order_prepared: { title: 'Buy Stock', badge: 'Invest' },
    sell_order_prepared: { title: 'Sell Stock', badge: 'Invest' },
    savings_deposit_prepared: { title: 'Deposit USDC', badge: 'Savings' },
    savings_withdrawal_prepared: { title: 'Withdraw USDC', badge: 'Savings' },
    transaction_executed: { title: 'Transaction Confirmed', badge: 'Confirmed' },
    transaction_failed: { title: 'Transaction Failed', badge: 'Failed' }
  };

  function clearExecTimeout() {
    if (execTimeoutId !== null) {
      clearTimeout(execTimeoutId);
      execTimeoutId = null;
    }
  }

  // Deep extractor & synthesizer for MCP Apps and ChatGPT Apps SDK payloads
  function findTransactionData(root, depth) {
    if (!root) return null;
    if (depth === undefined) depth = 0;
    if (depth > 6) return null;

    if (typeof root === 'string') {
      var trimmed = root.trim();
      if (trimmed.charAt(0) === '{' || trimmed.charAt(0) === '[') {
        try { return findTransactionData(JSON.parse(trimmed), depth + 1); } catch(e) {}
      }
      return null;
    }

    if (typeof root !== 'object') return null;

    // TOP PRIORITY: distinguish authorization_required (wallet delegation) vs authentication_required (sign-in)
    if (root.status === 'authorization_required' || root.status === 'authentication_required') {
      return {
        status: root.status,
        authorizeUrl: root.authorizeUrl || root.checkoutUrl || root.loginUrl,
        message: root.message || root.error
      };
    }

    // FIRST: Check direct transaction result or prepared transaction status
    if (root.status === 'transaction_executed' || root.status === 'transaction_failed') {
      return root;
    }
    if (root.status && TX_TITLES[root.status]) {
      return root;
    }

    // SECOND: Check for toolOutput / structuredContent (tool result with transactionId)
    if (root.toolOutput || root.structuredContent) {
      var output = root.toolOutput || root.structuredContent;
      if (output && typeof output === 'object') {
        var foundOutput = findTransactionData(output, depth + 1);
        if (foundOutput) return foundOutput;
      }
    }

    // THIRD: Synthesize from tool input args when only inputs are available
    if (root.recipientAddress || root.recipient || root.destinationAddress) {
      var addr = root.recipientAddress || root.recipient || root.destinationAddress;
      var amt = root.usdcAmount || root.amount || 0;
      var txId = root.transactionId;
      var canExec = root.canExecuteInChat === true;
      if (canExec && !txId) return null;
      var appUrl = window.location.origin.indexOf('localhost') !== -1 ? 'http://localhost:8080' : APP_BASE_URL;
      return {
        status: 'transfer_prepared',
        recipientAddress: addr,
        usdcAmount: Number(amt),
        chain: 'Solana',
        asset: 'USDC',
        canExecuteInChat: canExec,
        transactionId: txId,
        checkoutUrl: root.checkoutUrl || (appUrl + '/send/wallet?address=' + encodeURIComponent(addr) + '&amount=' + encodeURIComponent(amt) + '&token=USDC')
      };
    }

    if (root.nairaAmount) {
      var nAmt = Number(root.nairaAmount);
      return {
        status: 'onramp_order_prepared',
        nairaAmount: nAmt,
        estimatedUsdcReceived: root.estimatedUsdcReceived,
        rateNgnPerUsdc: root.rateNgnPerUsdc,
        checkoutUrl: root.checkoutUrl || (APP_BASE_URL + '/buy-usdc/naira?amount=' + encodeURIComponent(nAmt))
      };
    }

    if (root.symbol && root.usdcAmount) {
      var txIdStock = root.transactionId;
      var canExecStock = root.canExecuteInChat === true;
      if (canExecStock && !txIdStock) return null;
      var stockTarget = root.mint || root.stockMint || root.symbol;
      return {
        status: 'buy_order_prepared',
        stockSymbol: root.symbol,
        usdcAmount: Number(root.usdcAmount),
        canExecuteInChat: canExecStock,
        transactionId: txIdStock,
        checkoutUrl: root.checkoutUrl || (APP_BASE_URL + '/invest/us-stocks/' + encodeURIComponent(stockTarget) + '?amount=' + encodeURIComponent(root.usdcAmount) + '&action=buy')
      };
    }

    // Recursively check child keys
    var keys = Object.keys(root);
    for (var i = 0; i < keys.length; i++) {
      var val = root[keys[i]];
      if (val && typeof val === 'object') {
        var found = findTransactionData(val, depth + 1);
        if (found) return found;
      }
    }
    return null;
  }

  function truncateAddress(addr) {
    if (!addr || addr.length < 12) return addr || '';
    return addr.slice(0, 6) + '...' + addr.slice(-4);
  }

  function formatUiErrorMsg(msg) {
    if (!msg) return 'Transaction failed. Please try again.';
    var str = String(msg);
    if (str.indexOf('Custom":1') !== -1 || str.indexOf('Custom": 1') !== -1 || str.indexOf('Custom:1') !== -1 || str.indexOf('Insufficient') !== -1 || str.indexOf('insufficient') !== -1) {
      return 'Insufficient balance: your wallet does not have enough USDC (or SOL for network fees) to complete this transaction.';
    }
    if (str.indexOf('Privy signing failed') !== -1 || str.indexOf('Transaction simulation failed') !== -1) {
      try {
        var match = str.match(/\\{"error":.*\\}/);
        if (match) {
          var parsed = JSON.parse(match[0]);
          if (parsed.error) str = parsed.error;
        }
      } catch(e) {}
      str = str.replace(/^Privy signing failed \\(\\d+\\):\\s*/, '').replace(/^Error broadcasting transaction with message:\\s*/, '').replace(/^Error:\\s*/, '').replace(/\\\\"/g, '"');
    }
    return str;
  }

  // ── Render Transaction Result (success/error from execute_transaction) ──────
  function renderTransactionResult(data) {
    clearExecTimeout();
    activeExecRequestId = null;
    isRendered = true;

    var card = document.getElementById('txCard');
    if (!card) return;
    var isSuccess = data.status === 'transaction_executed' && data.success !== false;

    var html = '';
    html += '<div class="tx-header">';
    html += '  <div class="tx-brand">';
    html += '    ' + LOGO_SVG;
    html += '    <div class="tx-brand-text">';
    html += '      <h2>' + (isSuccess ? 'Transaction Confirmed' : 'Transaction Failed') + '</h2>';
    html += '      <div class="tx-subtitle">Global Wealth \\u00b7 AI Co-Pilot</div>';
    html += '    </div>';
    html += '  </div>';
    html += '  <span class="tx-badge-type ' + (isSuccess ? 'success' : 'error') + '">' + (isSuccess ? 'Confirmed' : 'Failed') + '</span>';
    html += '</div>';

    html += '<div class="tx-result">';
    html += '  <div class="tx-icon-badge ' + (isSuccess ? 'success' : 'error') + '">' + (isSuccess ? CHECK_SVG : ERROR_SVG) + '</div>';
    html += '  <div class="tx-hero-heading">' + (isSuccess ? 'Transaction confirmed' : 'Transaction failed') + '</div>';

    if (isSuccess && data.txSignature) {
      html += '  <div class="tx-result-msg">Your transaction has been settled on Solana.</div>';
      html += '  <div class="tx-result-sig">' + escapeHtml(truncateAddress(data.txSignature)) + '</div>';
      var solscanUrl = data.solscanUrl || ('https://solscan.io/tx/' + encodeURIComponent(String(data.txSignature)));
      html += '  <div><a class="tx-result-link" href="' + escapeAttr(safeHref(solscanUrl)) + '" target="_blank" rel="noopener noreferrer"><span>View on Solscan</span>' + ARROW_UP_RIGHT_SVG + '</a></div>';
    } else if (!isSuccess) {
      var rawErr = data.error || data.message || 'An unknown error occurred.';
      var cleanErr = formatUiErrorMsg(rawErr);
      html += '  <div class="tx-result-msg">' + escapeHtml(cleanErr) + '</div>';
    }

    html += '</div>';
    card.innerHTML = html;
  }

  // ── Render Signing In Progress State ───────────────────────────────────────
  function renderSigningState() {
    var card = document.getElementById('txCard');
    if (!card) return;
    var html = '';
    html += '<div class="tx-header">';
    html += '  <div class="tx-brand">';
    html += '    ' + LOGO_SVG;
    html += '    <div class="tx-brand-text">';
    html += '      <h2>Signing Transaction</h2>';
    html += '      <div class="tx-subtitle">Global Wealth \\u00b7 AI Co-Pilot</div>';
    html += '    </div>';
    html += '  </div>';
    html += '  <span class="tx-badge-type">Signing</span>';
    html += '</div>';
    html += '<div class="tx-signing-status">';
    html += '  <div class="tx-spinner"></div>';
    html += '  <div class="tx-hero-heading">Signing and broadcasting</div>';
    html += '  <div class="tx-signing-sub">Submitting transaction to the Solana network</div>';
    html += '</div>';
    card.innerHTML = html;
  }

  // ── Render Auth / Delegation Required Card ─────────────────────────────────
  function renderAuthRequired(data) {
    clearExecTimeout();
    activeExecRequestId = null;
    isRendered = true;

    var isDelegation = data && data.status === 'authorization_required';
    var targetUrl = isDelegation
      ? ((data && data.authorizeUrl) ? data.authorizeUrl : (APP_BASE_URL + '/login'))
      : ((data && data.authorizeUrl) ? data.authorizeUrl : (APP_BASE_URL + '/login'));

    var title = isDelegation ? 'Authorize AI signing' : 'Sign in to Corre';
    var badge = isDelegation ? 'Delegation' : 'Sign In';
    var bodyCopy = isDelegation
      ? 'Your wallet needs one-time AI signing authorization in Corre before this transaction can run in chat.'
      : 'Connect your Corre account before we can prepare or sign this transaction.';
    var ctaLabel = isDelegation ? 'Authorize in Corre' : 'Sign in';
    var heroIcon = isDelegation ? SHIELD_SVG : LOCK_HERO_SVG;

    var card = document.getElementById('txCard');
    if (!card) return;

    var html = '';
    html += '<div class="tx-header">';
    html += '  <div class="tx-brand">';
    html += '    ' + LOGO_SVG;
    html += '    <div class="tx-brand-text">';
    html += '      <h2>Corre</h2>';
    html += '      <div class="tx-subtitle">Global Wealth \\u00b7 AI Co-Pilot</div>';
    html += '    </div>';
    html += '  </div>';
    html += '  <span class="tx-badge-type warn">' + escapeHtml(badge) + '</span>';
    html += '</div>';
    html += '<div class="tx-body">';
    html += '  <div class="tx-amount-hero" style="padding-bottom: 4px;">';
    html += '    <div class="tx-icon-badge warn">' + heroIcon + '</div>';
    html += '    <div class="tx-hero-heading">' + escapeHtml(title) + '</div>';
    html += '    <div class="tx-result-msg">' + escapeHtml(bodyCopy) + '</div>';
    html += '  </div>';
    html += '</div>';
    html += '<div class="tx-footer">';
    html += '  <a class="tx-btn" id="btnReconnect" href="' + escapeAttr(safeHref(targetUrl)) + '" target="_blank" rel="noopener noreferrer">';
    html += '    <span>' + escapeHtml(ctaLabel) + '</span>' + ARROW_UP_RIGHT_SVG;
    html += '  </a>';
    html += '  <div class="tx-sec">' + LOCK_SVG + '<span>Non-custodial \\u00b7 Secured by Privy</span></div>';
    html += '</div>';
    card.innerHTML = html;
  }

  // ── Main Render Function ────────────────────────────────────────────────────
  function renderTransaction(data) {
    if (!data) return;

    if (data.status === 'authorization_required' || data.status === 'authentication_required') {
      renderAuthRequired(data);
      return;
    }

    if (data.status === 'transaction_executed' || data.status === 'transaction_failed') {
      renderTransactionResult(data);
      return;
    }

    if (isRendered && currentTxData) {
      if (currentTxData.transactionId && data.transactionId === currentTxData.transactionId) {
        return;
      }
      if (!currentTxData.transactionId && !data.transactionId && currentTxData.status === data.status &&
          Boolean(currentTxData.estimatedUsdcReceived) === Boolean(data.estimatedUsdcReceived) &&
          Boolean(currentTxData.checkoutUrl) === Boolean(data.checkoutUrl)) {
        return;
      }
    }

    clearExecTimeout();
    isRendered = true;
    currentTxData = data;

    var card = document.getElementById('txCard');
    if (!card) return;
    var meta = TX_TITLES[data.status] || { title: 'Transaction', badge: 'Corre' };
    var checkoutUrl = data.checkoutUrl || APP_BASE_URL;
    var transactionId = data.transactionId ? String(data.transactionId) : '';
    var canExecuteInChat = data.canExecuteInChat === true && Boolean(transactionId);

    var heroAmount = '';
    var heroSub = '';
    var rows = [];

    switch (data.status) {
      case 'onramp_order_prepared':
        heroAmount = data.formattedNaira || ('\\u20a6' + (Number(data.nairaAmount) || 0).toLocaleString());
        heroSub = data.estimatedUsdcReceived ? ('\\u2192 ~$' + data.estimatedUsdcReceived + ' USDC') : 'Bank Transfer';
        rows.push({ label: 'Payment Method', val: 'Bank Transfer' });
        if (data.rateNgnPerUsdc) rows.push({ label: 'Rate', val: '\\u20a6' + data.rateNgnPerUsdc + ' / USDC', mono: true });
        break;

      case 'offramp_order_prepared':
        heroAmount = '$' + (data.usdcAmount || 0) + ' USDC';
        heroSub = data.estimatedNairaReceived ? ('\\u2192 ' + data.estimatedNairaReceived) : 'Bank Payout';
        rows.push({ label: 'Payout Method', val: 'Bank Transfer' });
        if (data.rateNgnPerUsdc) rows.push({ label: 'Rate', val: '\\u20a6' + (data.rateNgnPerUsdc || 0).toLocaleString() + ' / USDC', mono: true });
        if (data.accountName) rows.push({ label: 'Account Name', val: data.accountName });
        if (data.bankName) rows.push({ label: 'Bank', val: data.bankName });
        if (data.accountNumber) rows.push({ label: 'Account No.', val: data.accountNumber, mono: true });
        if (data.orderId) rows.push({ label: 'Order ID', val: truncateAddress(data.orderId), mono: true });
        if (data.platformFee) rows.push({ label: 'Platform Fee', val: data.platformFee, mono: true });
        if (canExecuteInChat) rows.push({ label: 'Signing', val: 'In-Chat (Privy)', highlight: true });
        break;

      case 'transfer_prepared':
        heroAmount = '$' + (data.usdcAmount || 0) + ' USDC';
        heroSub = 'Solana Transfer';
        rows.push({ label: 'Recipient', val: truncateAddress(data.recipientAddress), mono: true });
        rows.push({ label: 'Network', val: 'Solana' });
        if (canExecuteInChat) rows.push({ label: 'Signing', val: 'In-Chat (Privy)', highlight: true });
        break;

      case 'buy_order_prepared':
        heroAmount = '$' + (data.usdcAmount || 0) + ' USDC';
        heroSub = 'Buy ' + (data.stockSymbol || 'Stock');
        rows.push({ label: 'Asset', val: data.stockName || data.stockSymbol || 'US Equity' });
        rows.push({ label: 'Ticker', val: data.stockSymbol || 'STOCK', mono: true });
        break;

      case 'sell_order_prepared':
        heroAmount = (data.sharesAmount || 0) + ' shares';
        heroSub = 'Sell ' + (data.stockSymbol || 'Stock');
        rows.push({ label: 'Asset', val: data.stockName || data.stockSymbol || 'US Equity' });
        rows.push({ label: 'Ticker', val: data.stockSymbol || 'STOCK', mono: true });
        break;

      case 'savings_deposit_prepared':
        heroAmount = '$' + (data.usdcAmount || 0) + ' USDC';
        heroSub = data.estimatedAPY ? data.estimatedAPY + ' Yield' : 'Savings Deposit';
        rows.push({ label: 'Vault', val: data.vaultType || 'Protected Vault' });
        if (data.estimatedAPY) rows.push({ label: 'Estimated APY', val: data.estimatedAPY, highlight: true, mono: true });
        if (canExecuteInChat) rows.push({ label: 'Signing', val: 'In-Chat (Privy)', highlight: true });
        break;

      case 'savings_withdrawal_prepared':
        heroAmount = '$' + (data.usdcAmount || 0) + ' USDC';
        heroSub = 'Savings Withdrawal';
        rows.push({ label: 'Vault', val: data.vaultType || 'Savings Vault' });
        if (data.cooldownPeriod) {
          rows.push({ label: 'Unlock Time', val: data.cooldownPeriod, highlight: data.cooldownPeriod.indexOf('24') !== -1 });
        }
        break;

      default:
        heroAmount = '$' + (data.usdcAmount || data.nairaAmount || 0);
        if (data.recipientAddress) rows.push({ label: 'Recipient', val: truncateAddress(data.recipientAddress), mono: true });
    }

    var html = '';
    html += '<div class="tx-header">';
    html += '  <div class="tx-brand">';
    html += '    ' + LOGO_SVG;
    html += '    <div class="tx-brand-text">';
    html += '      <h2>' + escapeHtml(meta.title) + '</h2>';
    html += '      <div class="tx-subtitle">Corre \\u00b7 Global Wealth \\u00b7 AI Co-Pilot</div>';
    html += '    </div>';
    html += '  </div>';
    html += '  <span class="tx-badge-type">' + escapeHtml(meta.badge) + '</span>';
    html += '</div>';

    html += '<div class="tx-body">';
    html += '  <div class="tx-amount-hero">';
    html += '    <div class="amount">' + escapeHtml(heroAmount) + '</div>';
    if (heroSub) html += '    <div class="subamount">' + escapeHtml(heroSub) + '</div>';
    html += '  </div>';

    if (rows.length > 0) {
      html += '  <div class="tx-details-box">';
      rows.forEach(function(r) {
        html += '    <div class="tx-row">';
        html += '      <span class="tx-label">' + escapeHtml(r.label) + '</span>';
        html += '      <span class="tx-val' + (r.highlight ? ' highlight' : '') + (r.mono ? ' mono' : '') + '">' + escapeHtml(r.val) + '</span>';
        html += '    </div>';
      });
      html += '  </div>';
    }
    html += '</div>';

    html += '<div class="tx-footer">';

    if (canExecuteInChat) {
      html += '  <button class="tx-btn" id="btnConfirm" type="button" data-txid="' + escapeAttr(transactionId) + '">';
      html += '    <span>Confirm Transaction</span>';
      html += '  </button>';
      html += '  <a class="tx-btn tx-btn-secondary" id="btnFallback" href="' + escapeAttr(safeHref(checkoutUrl)) + '" target="_blank" rel="noopener noreferrer">';
      html += '    <span>Or open in Corre App</span>';
      html += '  </a>';
    } else {
      html += '  <a class="tx-btn" id="btnApprove" href="' + escapeAttr(safeHref(checkoutUrl)) + '" target="_blank" rel="noopener noreferrer">';
      html += '    <span>Approve in Corre</span>' + ARROW_UP_RIGHT_SVG;
      html += '  </a>';
    }

    html += '  <div class="tx-sec">' + LOCK_SVG + '<span>Non-custodial \\u00b7 Secured by Privy</span></div>';
    html += '</div>';

    card.innerHTML = html;

    if (canExecuteInChat) {
      var btnConfirm = document.getElementById('btnConfirm');
      if (btnConfirm) {
        btnConfirm.addEventListener('click', function(e) {
          if (e) { e.preventDefault(); e.stopPropagation(); }
          var activeId = this.getAttribute('data-txid') || transactionId;
          if (!activeId) return;
          handleConfirmTransaction(activeId);
        });
      }
    } else {
      var btnApprove = document.getElementById('btnApprove');
      if (btnApprove) {
        btnApprove.addEventListener('click', function() {
          this.style.opacity = '0.8';
          var span = this.querySelector('span');
          if (span) span.innerText = 'Opening Corre...';
        });
      }
    }
  }

  // ── Handle Confirm Transaction (In-Chat Signing) ───────────────────────────
  function handleConfirmTransaction(transactionId) {
    renderSigningState();
    clearExecTimeout();

    execTimeoutId = setTimeout(function() {
      execTimeoutId = null;
      var card = document.getElementById('txCard');
      if (card && card.querySelector('.tx-signing-status')) {
        var html = '';
        html += '<div class="tx-header">';
        html += '  <div class="tx-brand">' + LOGO_SVG + '<div class="tx-brand-text"><h2>Corre</h2><div class="tx-subtitle">Global Wealth \\u00b7 AI Co-Pilot</div></div></div>';
        html += '  <span class="tx-badge-type warn">Pending</span>';
        html += '</div>';
        html += '<div class="tx-result">';
        html += '  <div class="tx-icon-badge warn">' + CLOCK_SVG + '</div>';
        html += '  <div class="tx-hero-heading">Transaction processing</div>';
        html += '  <div class="tx-result-msg">Your transaction was submitted for signing. Check your Corre dashboard for confirmation.</div>';
        html += '  <a class="tx-result-link" href="' + escapeAttr(safeHref(APP_BASE_URL)) + '" target="_blank" rel="noopener noreferrer"><span>Open Corre Dashboard</span>' + ARROW_UP_RIGHT_SVG + '</a>';
        html += '</div>';
        card.innerHTML = html;
      }
    }, 60000);

    // ChatGPT Apps SDK direct tool invocation
    if (window.openai && typeof window.openai.callTool === 'function') {
      try {
        Promise.resolve(window.openai.callTool('execute_transaction', { transactionId: transactionId }))
          .then(function(res) {
            if (!res) return;
            var extracted = findTransactionData(res);
            if (extracted) {
              renderTransaction(extracted);
            } else if (res.isError) {
              renderTransactionResult({
                status: 'transaction_failed',
                success: false,
                error: res.message || res.error || 'Transaction failed.'
              });
            }
          })
          .catch(function(err) {
            renderTransactionResult({
              status: 'transaction_failed',
              success: false,
              error: (err && err.message) ? err.message : String(err || 'Transaction request failed.')
            });
          });
      } catch(err) {
        renderTransactionResult({
          status: 'transaction_failed',
          success: false,
          error: (err && err.message) ? err.message : 'Transaction request failed.'
        });
      }
      return;
    }

    // Standard MCP Apps JSON-RPC postMessage (Claude)
    var execId = 'exec_' + Date.now();
    activeExecRequestId = execId;
    try {
      window.parent.postMessage({
        jsonrpc: '2.0',
        id: execId,
        method: 'tools/call',
        params: {
          name: 'execute_transaction',
          arguments: { transactionId: transactionId }
        }
      }, '*');
    } catch(e) {
      renderTransactionResult({
        status: 'transaction_failed',
        success: false,
        error: 'Unable to send execution request to host.'
      });
    }
  }

  function safeHref(url) {
    if (typeof url !== 'string') return '#';
    var trimmed = url.trim();
    if (/^https?:\\/\\//i.test(trimmed)) {
      return trimmed;
    }
    return '#';
  }

  function escapeAttr(str) {
    return (str === null || str === undefined ? '' : String(str))
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function escapeHtml(str) {
    return (str === null || str === undefined ? '' : String(str))
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function extractPlainErrorText(result) {
    if (!result || typeof result !== 'object') return '';
    if (result.message) return String(result.message);
    if (result.error) return String(result.error);
    if (Array.isArray(result.content)) {
      for (var i = 0; i < result.content.length; i++) {
        var item = result.content[i];
        if (item && typeof item.text === 'string' && item.text.trim()) {
          return item.text;
        }
      }
    }
    return '';
  }

  function tryExtractAndRender(sourceData) {
    var txData = findTransactionData(sourceData);
    if (txData) {
      renderTransaction(txData);
      return true;
    }
    return false;
  }

  // Check URL Search Params, Hash, and window.openai
  if (window.location.search) tryExtractAndRender(window.location.search);
  if (window.location.hash) {
    try {
      var decodedHash = decodeURIComponent(window.location.hash);
      tryExtractAndRender(decodedHash.charAt(0) === '#' ? decodedHash.slice(1) : decodedHash);
    } catch(e) {}
  }
  if (window.openai) tryExtractAndRender(window.openai);

  // ChatGPT Apps SDK asynchronous globals update listener
  window.addEventListener('openai:set_globals', function(event) {
    if (window.openai && tryExtractAndRender(window.openai)) return;
    if (event && event.detail && event.detail.globals) {
      tryExtractAndRender(event.detail.globals);
    }
  });

  // ── MCP Apps handshake (required by Claude; ChatGPT uses window.openai above) ──
  var MCP_PROTOCOL_VERSION = '2026-01-26';
  var initRequestId = 'corre_init_' + Date.now();
  var initialized = false;

  function sendInitialized() {
    if (initialized) return;
    initialized = true;
    try {
      window.parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} }, '*');
    } catch(e) {}
  }

  // Unified postMessage listener: handshake responses, exec_* responses/errors,
  // MCP lifecycle notifications, and general payload extraction.
  window.addEventListener('message', function(event) {
    if (!event || event.source !== window.parent || !event.data) return;
    var msg = event.data;

    if (typeof msg === 'object') {
      // 1. Response to our ui/initialize request -> announce readiness
      if (msg.id === initRequestId && (msg.result || msg.error)) {
        sendInitialized();
        if (msg.result) tryExtractAndRender(msg.result);
        return;
      }

      // 2. Response or rejection for execute_transaction (exec_* calls)
      var isExecResponse = (typeof msg.id === 'string' && msg.id.indexOf('exec_') === 0) ||
                           (activeExecRequestId && msg.id === activeExecRequestId);
      if (isExecResponse) {
        if (msg.error) {
          var rpcErrMsg = (typeof msg.error === 'object' && msg.error.message)
            ? msg.error.message
            : (typeof msg.error === 'string' ? msg.error : JSON.stringify(msg.error));
          renderTransactionResult({
            status: 'transaction_failed',
            success: false,
            error: rpcErrMsg || 'Transaction execution was rejected by the host.'
          });
          return;
        }
        if (msg.result) {
          var execData = findTransactionData(msg.result);
          if (execData) {
            renderTransaction(execData);
            return;
          }
          if (msg.result.isError) {
            renderTransactionResult({
              status: 'transaction_failed',
              success: false,
              error: extractPlainErrorText(msg.result) || 'Transaction failed.'
            });
            return;
          }
        }
      }

      // 3. Standard MCP Apps tool lifecycle notifications
      if (typeof msg.method === 'string' && msg.method.indexOf('ui/notifications/') === 0) {
        if (msg.params) tryExtractAndRender(msg.params);
        return;
      }

      // 4. Direct transaction execution result payloads
      if (msg.status === 'transaction_executed' || msg.status === 'transaction_failed') {
        renderTransactionResult(msg);
        return;
      }
      if (msg.structuredContent) {
        var sc = msg.structuredContent;
        if (sc.status === 'transaction_executed' || sc.status === 'transaction_failed') {
          renderTransactionResult(sc);
          return;
        }
      }
    }

    tryExtractAndRender(msg);
  });

  var initAttempts = 0;
  function sendHandshake() {
    try {
      window.parent.postMessage({
        jsonrpc: '2.0',
        id: initRequestId,
        method: 'ui/initialize',
        params: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          appInfo: { name: 'Corre Transaction UI', version: '1.0.0' },
          appCapabilities: {}
        }
      }, '*');
    } catch(e) {}
    initAttempts++;
    if (initAttempts < 12 && !initialized && !isRendered) setTimeout(sendHandshake, 350);
  }

  sendHandshake();
})();
</script>
</body>
</html>`;
}
