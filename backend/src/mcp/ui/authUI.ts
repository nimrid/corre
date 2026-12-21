/**
 * Generates self-contained HTML for in-chat authentication card (ui://corre/auth)
 */
function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function getSafeLoginHref(appBaseUrl?: string): string {
  const candidate = (appBaseUrl || "http://localhost:8080").trim().replace(/\/+$/, "");
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return `${candidate}/login`;
    }
  } catch {
    // Invalid URL -> fall back to safe href
  }
  return "#";
}

export function getAuthUIHTML(appBaseUrl?: string): string {
  const loginHref = escapeHtmlAttr(getSafeLoginHref(appBaseUrl));

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<title>Sign in to Corre</title>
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

  .auth-card {
    width: 100%;
    max-width: 392px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 20px;
    overflow: hidden;
    box-shadow: var(--shadow);
  }

  .auth-header {
    background: var(--card);
    padding: 16px 20px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border-bottom: 1px solid var(--border);
  }

  .auth-brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .auth-logo-svg {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    color: var(--primary);
  }

  .auth-brand-text h2 {
    font-family: 'Instrument Serif', Georgia, serif;
    font-size: 20px;
    font-weight: 400;
    color: var(--fg);
    letter-spacing: -0.01em;
    line-height: 1.1;
  }

  .auth-brand-text .auth-subtitle {
    font-size: 11px;
    color: var(--muted);
    margin-top: 2px;
    letter-spacing: 0.01em;
  }

  .auth-badge {
    padding: 4px 10px;
    border-radius: 9999px;
    font-size: 11px;
    font-weight: 500;
    background: var(--amber-bg);
    color: var(--amber);
    flex-shrink: 0;
  }

  .auth-body {
    padding: 26px 22px 22px;
    text-align: center;
  }

  .auth-icon-badge {
    width: 48px;
    height: 48px;
    border-radius: 9999px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 14px;
    background: var(--surface);
    color: var(--primary);
    border: 1px solid var(--border);
  }

  .auth-title {
    font-family: 'Instrument Serif', Georgia, serif;
    font-size: 26px;
    font-weight: 400;
    color: var(--fg);
    line-height: 1.15;
    margin-bottom: 8px;
  }

  .auth-msg {
    font-size: 13px;
    color: var(--muted);
    line-height: 1.55;
    margin-bottom: 22px;
  }

  .auth-btn {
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
    transition: opacity 0.18s ease, transform 0.18s ease;
    border: none;
    cursor: pointer;
  }

  .auth-btn:hover {
    opacity: 0.9;
    transform: translateY(-1px);
  }

  .auth-btn:active {
    transform: translateY(0);
  }

  .auth-btn:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }

  .auth-sec {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    font-size: 11px;
    color: var(--muted);
    margin-top: 14px;
  }
</style>
</head>
<body>

<div class="auth-card">
  <div class="auth-header">
    <div class="auth-brand">
      <svg class="auth-logo-svg" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><polygon points="32,24 64,24 80,44 64,64 32,64 16,44" fill="currentColor"/><polygon points="42,43 78,43 60,76" fill="var(--card)" stroke="currentColor" stroke-width="4.5" stroke-linejoin="round"/></svg>
      <div class="auth-brand-text">
        <h2>Corre</h2>
        <div class="auth-subtitle">Global Wealth · AI Co-Pilot</div>
      </div>
    </div>
    <span class="auth-badge">Sign In</span>
  </div>

  <div class="auth-body">
    <div class="auth-icon-badge">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
    </div>
    <h1 class="auth-title">Sign in to Corre</h1>
    <p class="auth-msg">Connect your Corre account to view balances, earn dollar yields, and invest in US stocks.</p>

    <a class="auth-btn" href="${loginHref}" target="_blank" rel="noopener noreferrer">
      <span>Sign in to Corre</span>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>
    </a>

    <div class="auth-sec">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
      <span>Non-custodial · Secured by Privy</span>
    </div>
  </div>
</div>

<script>
(function() {
  'use strict';

  // ── MCP Apps handshake (required by Claude; ChatGPT injects window.openai) ──
  var MCP_PROTOCOL_VERSION = '2026-01-26';
  var initRequestId = 'corre_auth_init_' + Date.now();
  var initialized = false;

  function sendInitialized() {
    if (initialized) return;
    initialized = true;
    try {
      window.parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} }, '*');
    } catch(e) {}
  }

  window.addEventListener('message', function(event) {
    if (!event || event.source !== window.parent || !event.data || typeof event.data !== 'object') return;
    var msg = event.data;
    if (msg.id === initRequestId && (msg.result || msg.error)) {
      sendInitialized();
    }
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
          appInfo: { name: 'Corre Auth UI', version: '1.0.0' },
          appCapabilities: {}
        }
      }, '*');
    } catch(e) {}
    initAttempts++;
    if (initAttempts < 12 && !initialized) setTimeout(sendHandshake, 350);
  }

  sendHandshake();
})();
</script>
</body>
</html>`;
}
