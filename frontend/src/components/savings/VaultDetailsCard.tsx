import { type ReactNode } from "react";
import { formatApy } from "@/utils/yieldCalculations";

export interface VaultDetailsCardProps {
  vaultType: "regular" | "protected";
  apy: number | null;
}

interface DetailRow {
  label: string;
  value: ReactNode;
}

export function VaultDetailsCard({ vaultType, apy }: VaultDetailsCardProps) {
  const isRegular = vaultType === "regular";
  const hasApy = typeof apy === "number" && Number.isFinite(apy);

  const rows: DetailRow[] = [
    {
      label: "Rate",
      value: hasApy ? (
        <>
          Variable{" "}
          <span className="font-mono tabular-nums font-medium text-foreground">
            {formatApy(apy)}
          </span>{" "}
          APY, updated live from lending market demand.
        </>
      ) : (
        "Variable APY, updated live from lending market demand."
      ),
    },
    {
      label: "Withdrawal speed",
      value: isRegular
        ? "Withdrawals settle after a ~24-hour cooldown, then claim USDC back to your wallet here."
        : "Instant access — withdraw USDC directly to your wallet anytime with zero cooldown.",
    },
    {
      label: "Protection",
      value: isRegular
        ? "Standard yield vault optimized for higher variable rates without automated coverage."
        : "Automated risk coverage built in for conservative USD savings.",
    },
    {
      label: "Minimum & fees",
      value: (
        <>
          <span className="font-mono tabular-nums font-medium text-foreground">
            $1.00
          </span>{" "}
          minimum deposit or withdrawal · network fees sponsored when eligible.
        </>
      ),
    },
  ];

  return (
    <section
      aria-label="How this vault works"
      className="rounded-2xl border border-border bg-card p-6 space-y-4"
    >
      <h2 className="font-serif text-2xl font-normal tracking-tight text-foreground">
        How this vault works
      </h2>

      <dl className="divide-y divide-border">
        {rows.map((row) => (
          <div
            key={row.label}
            className="py-3.5 first:pt-0 last:pb-0 grid grid-cols-1 sm:grid-cols-3 gap-1 sm:gap-4"
          >
            <dt className="text-xs font-medium text-muted-foreground">
              {row.label}
            </dt>
            <dd className="sm:col-span-2 text-sm text-muted-foreground leading-relaxed">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
