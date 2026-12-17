import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import Navigation from "@/components/Navigation";
import Footer from "@/components/Footer";

export interface PublicArticleLayoutProps {
  kicker: string;
  title: string;
  subtitle?: string;
  meta?: string;
  children: ReactNode;
}

export function PublicArticleLayout({
  kicker,
  title,
  subtitle,
  meta,
  children,
}: PublicArticleLayoutProps) {
  const navigate = useNavigate();

  const handleBack = () => {
    if (
      typeof window !== "undefined" &&
      window.history.length > 1 &&
      document.referrer.includes(window.location.host)
    ) {
      navigate(-1);
    } else {
      navigate("/");
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <Navigation />

      <main className="flex-1 max-w-4xl mx-auto px-4 sm:px-6 pt-24 pb-16 space-y-6 w-full">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors rounded-md px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <header className="bg-brand-bg border border-border rounded-2xl p-6 sm:p-8 space-y-3">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">
            {kicker}
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
            {title}
          </h1>
          {subtitle && (
            <p className="text-base sm:text-lg text-muted-foreground leading-relaxed">
              {subtitle}
            </p>
          )}
          {meta && (
            <p className="font-mono text-xs text-muted-foreground pt-1">
              {meta}
            </p>
          )}
        </header>

        <article className="bg-card border border-border rounded-2xl p-6 sm:p-8">
          {children}
        </article>
      </main>

      <Footer />
    </div>
  );
}

export default PublicArticleLayout;
