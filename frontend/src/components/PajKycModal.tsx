import { useState, useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/services/apiClient";
import { cn } from "@/lib/utils";

type PajIdType = "BVN" | "NIN";
type PajCountry = "NG" | "GH" | "TZ" | "KE" | "ZA";

const COUNTRY_OPTIONS: { code: PajCountry; label: string }[] = [
  { code: "NG", label: "Nigeria (NG)" },
  { code: "GH", label: "Ghana (GH)" },
  { code: "KE", label: "Kenya (KE)" },
  { code: "TZ", label: "Tanzania (TZ)" },
  { code: "ZA", label: "South Africa (ZA)" },
];

export function isPajKycError(
  errData: { kycRequired?: boolean; error?: string; message?: string } | null,
  fallbackMessage?: string,
): boolean {
  if (errData?.kycRequired) return true;
  const text = `${errData?.error ?? ""} ${errData?.message ?? ""} ${fallbackMessage ?? ""}`;
  return /\b(kyc|bvn|nin|government\s*id|gov\s*id|identity\s*verif|verify\s*your\s*(identity|government\s*id|id)|id\s*verif|tier\s*limit)/i.test(text);
}

interface PajKycModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  pajToken: string | null;
}

export function PajKycModal({
  isOpen,
  onClose,
  onSuccess,
  pajToken,
}: PajKycModalProps) {
  const [idType, setIdType] = useState<PajIdType>("BVN");
  const [country, setCountry] = useState<PajCountry>("NG");
  const [idNumber, setIdNumber] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [verified, setVerified] = useState(false);
  const successTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSuccessTimeout = () => {
    if (successTimeoutRef.current !== null) {
      clearTimeout(successTimeoutRef.current);
      successTimeoutRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      clearSuccessTimeout();
      return;
    }
    setIdType("BVN");
    setCountry("NG");
    setIdNumber("");
    setLoading(false);
    setError("");
    setVerified(false);
  }, [isOpen]);

  useEffect(() => {
    return () => {
      clearSuccessTimeout();
    };
  }, []);

  const isNigeria = country === "NG";
  const cleanedId = isNigeria
    ? idNumber.replace(/\D/g, "")
    : idNumber.trim();
  const canSubmit = isNigeria
    ? cleanedId.length === 11
    : cleanedId.length >= 6 && cleanedId.length <= 24;

  const handleSubmit = async () => {
    if (!canSubmit) {
      setError(
        isNigeria
          ? `Please enter your 11-digit ${idType}.`
          : "Please enter a valid government ID number.",
      );
      return;
    }

    setLoading(true);
    setError("");
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (pajToken) {
        headers["x-paj-token"] = pajToken;
      }

      const res = await apiFetch("/paj-ramp/kyc", {
        method: "POST",
        headers,
        body: JSON.stringify({
          idType,
          idNumber: cleanedId,
          country,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data?.error || data?.message || "Identity verification failed. Please check your details.",
        );
      }

      setVerified(true);
      clearSuccessTimeout();
      successTimeoutRef.current = setTimeout(() => {
        successTimeoutRef.current = null;
        onSuccess();
        onClose();
      }, 1200);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Identity verification failed. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      if (loading) return;
      clearSuccessTimeout();
      onClose();
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md bg-card border-border">
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl font-normal tracking-tight">
            {verified ? "Identity Verified" : "One-Time Identity Check"}
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            {verified
              ? "Your PAJ Ramp account is verified. You can continue your transfer."
              : "PAJ Ramp requires a one-time BVN or NIN check to process Naira transfers."}
          </DialogDescription>
        </DialogHeader>

        {verified ? (
          <div className="text-center py-6 space-y-3">
            <div className="w-14 h-14 bg-emerald-500/10 border border-emerald-500/20 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7 text-emerald-700 dark:text-emerald-400" />
            </div>
            <p className="text-sm text-muted-foreground">
              Verification complete — returning to your order...
            </p>
          </div>
        ) : (
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                ID Type
              </Label>
              <div className="grid grid-cols-2 gap-2">
                {(["BVN", "NIN"] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      setIdType(type);
                      setError("");
                    }}
                    className={cn(
                      "h-10 rounded-xl border text-sm font-medium transition-colors",
                      idType === type
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground hover:bg-muted",
                    )}
                  >
                    {type}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="paj-kyc-country" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Issuing Country
              </Label>
              <select
                id="paj-kyc-country"
                value={country}
                onChange={(e) => {
                  setCountry(e.target.value as PajCountry);
                  setError("");
                }}
                className="w-full h-10 px-3 rounded-xl border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {COUNTRY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="paj-kyc-id-number" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                {idType} Number
              </Label>
              <input
                id="paj-kyc-id-number"
                type="text"
                inputMode={isNigeria ? "numeric" : "text"}
                autoComplete="off"
                value={idNumber}
                onChange={(e) => {
                  const val = isNigeria
                    ? e.target.value.replace(/\D/g, "").slice(0, 11)
                    : e.target.value.slice(0, 24);
                  setIdNumber(val);
                  if (error) setError("");
                }}
                placeholder={isNigeria ? `Enter 11-digit ${idType}` : `Enter ${idType} number`}
                className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-foreground font-mono tabular-nums text-base tracking-wider placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canSubmit && !loading) {
                    void handleSubmit();
                  }
                }}
              />
            </div>

            <div className="rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-muted-foreground leading-relaxed">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400 mt-0.5" />
              <p>
                Encrypted at rest (AES-256) and verified via PAJ Ramp for compliance.
              </p>
            </div>

            {error && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-xl">
                <p className="text-sm text-destructive dark:text-red-400">{error}</p>
              </div>
            )}

            <Button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={loading || !canSubmit}
              className="w-full rounded-full"
              size="lg"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Verifying...
                </>
              ) : (
                `Verify ${idType}`
              )}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

