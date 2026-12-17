import React from "react";
import {
  Shield,
  Lock,
  Layers,
  TrendingUp,
  Coins,
  Globe,
  Flame,
  Sparkles,
  Info,
  FileText,
  Building2,
  CheckCircle2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { RwaDetailContent, RwaFeatureCard } from "@/config/rwaTokenContent";

interface RwaContentRendererProps {
  content: RwaDetailContent;
  feePct: number;
}

const renderIcon = (name: RwaFeatureCard["iconName"]) => {
  switch (name) {
    case "Shield":
      return <Shield className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />;
    case "Lock":
      return <Lock className="w-4 h-4 text-primary shrink-0" />;
    case "TrendingUp":
      return <TrendingUp className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />;
    case "Coins":
      return <Coins className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />;
    case "Globe":
      return <Globe className="w-4 h-4 text-amber-800 dark:text-amber-300 shrink-0" />;
    case "Flame":
      return <Flame className="w-4 h-4 text-orange-700 dark:text-orange-400 shrink-0" />;
    case "Sparkles":
      return <Sparkles className="w-4 h-4 text-primary shrink-0" />;
    case "Layers":
    default:
      return <Layers className="w-4 h-4 text-primary shrink-0" />;
  }
};

export const RwaContentRenderer: React.FC<RwaContentRendererProps> = ({
  content,
  feePct,
}) => {
  return (
    <>
      {/* Overview Banner */}
      <section className="rounded-2xl border border-border bg-card p-6 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge
            variant="secondary"
            className="gap-1 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 text-xs"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{content.headlineBadge}</span>
          </Badge>
          {content.yieldBadge && (
            <Badge variant="outline" className="font-mono tabular-nums text-xs">
              {content.yieldBadge}
            </Badge>
          )}
          {content.tenorBadge && (
            <Badge variant="outline" className="font-mono tabular-nums text-xs">
              {content.tenorBadge}
            </Badge>
          )}
        </div>
        <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
          {content.title}
        </h2>
        <div className="space-y-2.5">
          {content.summary.map((paragraph, idx) => (
            <p key={idx} className="text-sm text-muted-foreground leading-relaxed">
              {paragraph}
            </p>
          ))}
        </div>
      </section>

      {/* Section: What is this Asset? */}
      <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Layers className="w-5 h-5 text-primary shrink-0" />
          <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
            {content.whatIsTitle}
          </h2>
        </div>

        <div className="space-y-3 text-sm text-muted-foreground leading-relaxed">
          {content.whatIsParagraphs.map((p, idx) => (
            <p key={idx}>{p}</p>
          ))}

          {content.whatIsCards && content.whatIsCards.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {content.whatIsCards.map((card, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-muted/35 border border-border/60 p-4 space-y-2"
                >
                  <div className="flex items-center gap-2 text-foreground font-semibold text-xs uppercase tracking-wide">
                    {renderIcon(card.iconName)}
                    <span>{card.title}</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {card.description}
                  </p>
                </div>
              ))}
            </div>
          )}

          {content.summaryNote && (
            <div className="rounded-xl bg-primary/5 border border-primary/20 p-4 flex items-start gap-2.5 text-xs text-foreground">
              <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <span className="font-semibold text-foreground">Summary: </span>
                {content.summaryNote}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Section: Key Terms of the Offer */}
      <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-primary shrink-0" />
            <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
              Key Terms of the Offer
            </h2>
          </div>
          {content.termSheetBadge && (
            <Badge variant="outline" className="text-xs">
              {content.termSheetBadge}
            </Badge>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {content.terms.map((term, idx) => (
            <div
              key={idx}
              className="rounded-xl bg-muted/35 border border-border/60 p-3.5 space-y-1"
            >
              <span className="text-muted-foreground block">{term.label}</span>
              <p
                className={`font-semibold ${
                  term.isHighlight
                    ? "font-mono tabular-nums text-emerald-700 dark:text-emerald-400"
                    : "text-foreground"
                }`}
              >
                {term.value}
              </p>
            </div>
          ))}

          {/* Dynamic Trading Fee */}
          <div className="rounded-xl bg-muted/35 border border-border/60 p-3.5 space-y-1">
            <span className="text-muted-foreground block">Trading Fee</span>
            <p className="font-mono tabular-nums font-semibold text-foreground">
              {feePct}% Protocol Fee
            </p>
          </div>
        </div>
      </section>

      {/* Section: About Issuer */}
      <section className="rounded-2xl border border-border bg-card p-6 space-y-3">
        <div className="flex items-center gap-2.5">
          <Building2 className="w-5 h-5 text-primary shrink-0" />
          <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
            {content.aboutIssuerTitle}
          </h2>
        </div>

        <div className="space-y-3 text-sm text-muted-foreground leading-relaxed">
          {content.aboutIssuerParagraphs.map((p, idx) => (
            <p key={idx}>{p}</p>
          ))}
        </div>
      </section>

      {/* Section: Why Consider This Offer */}
      <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="w-5 h-5 text-primary shrink-0" />
          <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
            {content.whyConsiderTitle}
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {content.whyConsiderCards.map((card, idx) => (
            <div
              key={idx}
              className="rounded-xl bg-muted/35 border border-border/60 p-4 space-y-1.5"
            >
              <div className="flex items-center gap-2">
                {renderIcon(card.iconName)}
                <h3 className="font-semibold text-xs text-foreground uppercase tracking-wide">
                  {card.title}
                </h3>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {card.description}
              </p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
};
