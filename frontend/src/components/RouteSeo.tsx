import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const SITE_ORIGIN = "https://corre.bond";

interface RouteMeta {
  title: string;
  description: string;
  canonicalPath?: string;
  noindex?: boolean;
}

const DEFAULT_PUBLIC_META: RouteMeta = {
  title: "Corre — US Stocks, High-Yield Dollars & Private Markets",
  description:
    "Own 190+ US stocks, African private markets, and high-yield USD savings in one calm app — with an AI co-pilot for ChatGPT and Claude, plus instant Naira ramps.",
  canonicalPath: "/",
  noindex: false,
};

const EXACT_ROUTE_META: Record<string, RouteMeta> = {
  "/": DEFAULT_PUBLIC_META,
  "/about": {
    title: "About Corre — Borderless Wealth & Dollar Savings",
    description:
      "Learn how Corre brings 190+ US stocks, automated high-yield USD savings, African private markets, Naira ramps, and an AI co-pilot into one self-custodial app.",
    canonicalPath: "/about",
  },
  "/ai-guide": {
    title: "Corre AI Co-Pilot Guide — Connect ChatGPT & Claude (MCP)",
    description:
      "Connect your Corre account to ChatGPT or Claude via MCP to check balances, earn USD yield, trade US stocks, and send money with natural language.",
    canonicalPath: "/ai-guide",
  },
  "/terms": {
    title: "Terms of Service — Corre",
    description: "Read the Corre Terms of Service governing your use of the Corre platform.",
    canonicalPath: "/terms",
  },
  "/privacy": {
    title: "Privacy Policy — Corre",
    description: "Learn how Corre collects, uses, and protects your account and wallet data.",
    canonicalPath: "/privacy",
  },
  "/disclaimer": {
    title: "Risk Disclaimer — Corre",
    description:
      "Important financial, market, and digital-asset risk disclosures for using Corre.",
    canonicalPath: "/disclaimer",
  },
  "/login": {
    title: "Sign In — Corre",
    description: "Sign in to your Corre account.",
    canonicalPath: "/login",
    noindex: true,
  },
  "/home": {
    title: "Portfolio — Corre",
    description: "Your unified Corre wealth dashboard.",
    noindex: true,
  },
  "/send": {
    title: "Send Money — Corre",
    description: "Send USD to wallets or bank accounts.",
    noindex: true,
  },
  "/save": {
    title: "Save & Earn — Corre",
    description: "Earn live daily yield on USD savings.",
    noindex: true,
  },
  "/invest": {
    title: "Invest — Corre",
    description: "Invest in US stocks and African private markets.",
    noindex: true,
  },
  "/buy-usdc": {
    title: "Deposit USD — Corre",
    description: "Fund your Corre account via Naira or crypto.",
    noindex: true,
  },
  "/referrals": {
    title: "Referrals — Corre",
    description: "Invite friends to Corre and earn referral rewards.",
    noindex: true,
  },
};

function resolveRouteMeta(pathname: string): RouteMeta {
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, "") : "/";
  if (EXACT_ROUTE_META[cleanPath]) {
    return EXACT_ROUTE_META[cleanPath];
  }
  if (cleanPath.startsWith("/invest/us-stocks")) {
    return { title: "US Stocks — Corre", description: "Trade 190+ US stocks on Corre.", noindex: true };
  }
  if (cleanPath.startsWith("/invest/private-market")) {
    return { title: "Private Markets — Corre", description: "Explore African private market opportunities on Corre.", noindex: true };
  }
  if (cleanPath.startsWith("/save/")) {
    return { title: "USD Savings Vault — Corre", description: "Manage your Corre USD savings vault.", noindex: true };
  }
  if (cleanPath.startsWith("/send/")) {
    return { title: "Send Money — Corre", description: "Send funds from your Corre account.", noindex: true };
  }
  if (cleanPath.startsWith("/buy-usdc/")) {
    return { title: "Deposit USD — Corre", description: "Fund your Corre account.", noindex: true };
  }
  return {
    title: "Page Not Found — Corre",
    description: "The requested page could not be found on Corre.",
    noindex: true,
  };
}

function upsertMeta(attr: "name" | "property", key: string, content: string): void {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertCanonical(href: string): void {
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "canonical");
    document.head.appendChild(link);
  }
  link.setAttribute("href", href);
}

/**
 * Keeps document title, meta description, robots directive, canonical link,
 * and Open Graph / Twitter tags synchronized with the active route.
 */
export function RouteSeo() {
  const { pathname } = useLocation();

  useEffect(() => {
    const meta = resolveRouteMeta(pathname);
    const canonicalUrl = `${SITE_ORIGIN}${meta.canonicalPath ?? (pathname === "/" ? "/" : pathname.replace(/\/+$/, ""))}`;

    document.title = meta.title;
    upsertMeta("name", "description", meta.description);
    upsertMeta("name", "robots", meta.noindex ? "noindex, nofollow" : "index, follow");
    upsertCanonical(canonicalUrl);

    upsertMeta("property", "og:title", meta.title);
    upsertMeta("property", "og:description", meta.description);
    upsertMeta("property", "og:url", canonicalUrl);

    upsertMeta("name", "twitter:title", meta.title);
    upsertMeta("name", "twitter:description", meta.description);
  }, [pathname]);

  return null;
}

