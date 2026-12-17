import React, { useState, useEffect } from "react";
import { ArrowLeft, MapPin, UploadCloud, CheckCircle2, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import { usePrivy } from "@privy-io/react-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { clampNonNegativeNumber } from "@/utils/investingHelpers";

interface InvestmentHistoryItem {
  id: string;
  investmentId: string;
  amount: number | string;
  status: string;
  createdAt: string;
  expectedShares?: number | string;
}

interface LegacyVentureDetailsViewProps {
  ventureId?: string;
  initialAmount?: string;
}

const TARGET_AMOUNT_NGN = 2_000_000;
const MIN_INVESTMENT_NGN = 5_000;
const MAX_ROI_RATE = 0.15;

export const LegacyVentureDetailsView: React.FC<LegacyVentureDetailsViewProps> = ({
  ventureId = "nilep-palm-oil",
  initialAmount = "",
}) => {
  const { toast } = useToast();
  const { user } = usePrivy();

  const [buyDialogOpen, setBuyDialogOpen] = useState(false);
  const [amount, setAmount] = useState(initialAmount);
  const [submitting, setSubmitting] = useState(false);
  const [calcAmount, setCalcAmount] = useState("5000");

  const calcAmountNum = clampNonNegativeNumber(calcAmount);
  const expectedProfit = calcAmountNum * MAX_ROI_RATE;
  const expectedTotal = calcAmountNum + expectedProfit;

  const [, setSelectedFile] = useState<File | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const [history, setHistory] = useState<InvestmentHistoryItem[]>([]);
  const [totalInvested, setTotalInvested] = useState<number>(0);

  const safeTotalInvested = clampNonNegativeNumber(totalInvested);
  const fundingProgress = Math.min(
    100,
    Math.max(0, (safeTotalInvested / TARGET_AMOUNT_NGN) * 100)
  );
  const currentQuarter = `Q${Math.floor(new Date().getMonth() / 3) + 1}`;

  useEffect(() => {
    if (initialAmount) {
      setAmount(initialAmount);
      setBuyDialogOpen(true);
    }
  }, [initialAmount]);

  useEffect(() => {
    if (ventureId === "nilep-palm-oil") {
      fetch(
        `${
          import.meta.env.VITE_BACKEND_URL || "http://localhost:4000"
        }/investments/private-market/${ventureId}/stats`
      )
        .then((res) => res.json())
        .then((data) => {
          if (typeof data.totalInvested === "number") {
            setTotalInvested(data.totalInvested);
          }
        })
        .catch((err) => console.error("Error fetching stats:", err));
    }
  }, [ventureId]);

  useEffect(() => {
    if (user?.id && ventureId === "nilep-palm-oil") {
      fetch(
        `${
          import.meta.env.VITE_BACKEND_URL || "http://localhost:4000"
        }/investments/private-market/history/${user.id}`
      )
        .then((res) => res.json())
        .then((data) => {
          if (Array.isArray(data)) {
            setHistory(
              data.filter(
                (item: InvestmentHistoryItem) => item.investmentId === ventureId
              )
            );
          }
        })
        .catch((err) => console.error("Error fetching history:", err));
    }
  }, [user?.id, ventureId, submitting]);

  const handleImageUpload = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      toast({
        title: "Error",
        description: "File size must be less than 2MB",
        variant: "destructive",
      });
      return;
    }

    try {
      setUploadingImage(true);
      const formData = new FormData();
      formData.append("file", file);
      formData.append(
        "upload_preset",
        import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || "Corre_image"
      );

      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${
          import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || "Corre"
        }/image/upload`,
        {
          method: "POST",
          body: formData,
        }
      );

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error?.message || "Failed to upload image");
      }

      setUploadedImageUrl(data.secure_url);
      toast({ title: "Success", description: "Image uploaded successfully." });
    } catch (error: unknown) {
      console.error(error);
      const msg = error instanceof Error ? error.message : "Upload failed";
      toast({ title: "Error", description: msg, variant: "destructive" });
    } finally {
      setUploadingImage(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      setSelectedFile(file);
      handleImageUpload(file);
    }
  };

  const handleInvestAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (raw === "") {
      setAmount("");
      return;
    }
    const parsed = Number(raw);
    if (!Number.isNaN(parsed) && parsed < 0) {
      setAmount("0");
      return;
    }
    setAmount(raw);
  };

  const handleSubmitInvestment = async () => {
    const numericAmount = clampNonNegativeNumber(amount);
    if (!amount || numericAmount < MIN_INVESTMENT_NGN) {
      toast({
        title: "Error",
        description: "Minimum amount is 5000 NGN.",
        variant: "destructive",
      });
      return;
    }
    if (!uploadedImageUrl) {
      toast({
        title: "Error",
        description: "Please upload your receipt first.",
        variant: "destructive",
      });
      return;
    }
    if (!user?.id) {
      toast({
        title: "Error",
        description: "You must be logged in.",
        variant: "destructive",
      });
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch(
        `${
          import.meta.env.VITE_BACKEND_URL || "http://localhost:4000"
        }/investments/private-market`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            privyUserId: user.id,
            investmentId: ventureId,
            amount,
            receiptImageUrl: uploadedImageUrl,
          }),
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to submit investment");

      toast({
        title: "Success",
        description:
          "Investment submitted successfully! We will verify and allocate your share.",
      });
      setUploadedImageUrl(null);
      setSelectedFile(null);
      setAmount("");
    } catch (error: unknown) {
      console.error(error);
      const msg =
        error instanceof Error ? error.message : "Failed to submit investment";
      toast({ title: "Error", description: msg, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="space-y-6">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3">
          <Link
            to="/invest/private-market"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to African Markets</span>
          </Link>
        </div>

        {/* 8/4 Bone White Editorial Brokerage Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column (8 cols) */}
          <div className="lg:col-span-8 space-y-6">
            {/* 1. Editorial Venture Header */}
            <header className="bg-brand-bg border border-border rounded-2xl p-6 space-y-6">
              <div className="space-y-2.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                  PRIVATE VENTURE
                </p>
                <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-foreground">
                  Palm Oil Mill Operations
                </h1>
                <p className="text-sm text-muted-foreground flex items-center gap-1.5 flex-wrap">
                  <MapPin className="w-4 h-4 shrink-0" />
                  <span>Nilep &bull; Cross River State, Nigeria</span>
                </p>
              </div>

              {/* Funding Progress */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-muted-foreground">Funding Progress</span>
                  <span className="font-mono tabular-nums font-medium text-foreground">
                    {fundingProgress.toFixed(1)}% &bull; Min. ₦
                    {MIN_INVESTMENT_NGN.toLocaleString()}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Funding progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(fundingProgress)}
                  className="h-2 w-full rounded-full bg-muted overflow-hidden"
                >
                  <div
                    className="h-full rounded-full bg-primary transition-transform duration-300 origin-left"
                    style={{ width: `${fundingProgress}%` }}
                  />
                </div>
              </div>

              {/* 4 Real Structured Metrics */}
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                <div className="rounded-xl border border-border bg-card p-3.5 space-y-1 min-w-0">
                  <span className="text-xs text-muted-foreground block">
                    Expected ROI
                  </span>
                  <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                    10% - 15%
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-card p-3.5 space-y-1 min-w-0">
                  <span className="text-xs text-muted-foreground block">
                    Cycle
                  </span>
                  <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-foreground">
                    {currentQuarter}
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-card p-3.5 space-y-1 min-w-0">
                  <span className="text-xs text-muted-foreground block">
                    Target Amount
                  </span>
                  <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-foreground truncate">
                    ₦{TARGET_AMOUNT_NGN.toLocaleString()}
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-card p-3.5 space-y-1 min-w-0">
                  <span className="text-xs text-muted-foreground block">
                    Total Invested
                  </span>
                  <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-foreground truncate">
                    ₦{safeTotalInvested.toLocaleString()}
                  </p>
                </div>
              </div>
            </header>

            {/* 2. Inline Upload Transfer Receipt */}
            <section className="rounded-2xl border border-border bg-card p-6 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-serif text-xl sm:text-2xl font-normal tracking-tight text-foreground flex items-center gap-2.5">
                  <UploadCloud className="w-5 h-5 text-primary shrink-0" />
                  <span>Upload Transfer Receipt</span>
                </h2>
                <span className="font-mono tabular-nums text-xs text-muted-foreground shrink-0">
                  Min. ₦{MIN_INVESTMENT_NGN.toLocaleString()}
                </span>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="invest-amount">Investment Amount (NGN)</Label>
                  <Input
                    id="invest-amount"
                    type="number"
                    placeholder="5000"
                    value={amount}
                    onChange={handleInvestAmountChange}
                    min="5000"
                    className="font-mono tabular-nums"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="receipt-upload">Upload Payment Receipt</Label>
                  <Input
                    id="receipt-upload"
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    disabled={uploadingImage || submitting}
                  />

                  {uploadingImage && (
                    <div className="mt-2 inline-flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                      <span>Uploading receipt...</span>
                    </div>
                  )}

                  {uploadedImageUrl && (
                    <div className="mt-3 space-y-4">
                      <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Receipt uploaded</span>
                      </div>
                      <img
                        src={uploadedImageUrl}
                        alt="Uploaded Document"
                        className="w-full max-w-md rounded-xl border border-border shadow-sm"
                      />
                      <Button
                        className="w-full rounded-full"
                        onClick={handleSubmitInvestment}
                        disabled={submitting || uploadingImage || !amount}
                      >
                        {submitting ? "Submitting..." : "Submit Investment"}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* 3. Your Investment History */}
            <section className="rounded-2xl border border-border bg-card p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-serif text-xl sm:text-2xl font-normal tracking-tight text-foreground flex items-center gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-primary shrink-0" />
                  <span>Your Investment History</span>
                </h2>
                {history.length > 0 && (
                  <span className="font-mono tabular-nums text-xs text-muted-foreground">
                    {history.length} {history.length === 1 ? "entry" : "entries"}
                  </span>
                )}
              </div>

              {history.length === 0 ? (
                <p className="text-sm text-muted-foreground py-2">
                  No investments recorded for this venture yet.
                </p>
              ) : (
                <div className="divide-y divide-border/60">
                  {history.map((tx) => (
                    <div
                      key={tx.id}
                      className="py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-mono tabular-nums font-semibold text-base text-foreground">
                          ₦{Number(tx.amount).toLocaleString()} NGN
                        </div>
                        <div className="font-mono tabular-nums text-xs text-muted-foreground">
                          {new Date(tx.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <div className="sm:text-right shrink-0">
                        {tx.status === "CONFIRMED" ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                            Confirmed
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20">
                            Pending Verification
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right Column (4 cols sticky) */}
          <aside className="lg:col-span-4 lg:sticky lg:top-20 space-y-4">
            <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
              <div className="space-y-1">
                <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                  ROI ESTIMATOR
                </p>
                <h2 className="font-serif text-xl sm:text-2xl font-normal tracking-tight text-foreground">
                  Returns Calculator
                </h2>
              </div>

              <div className="space-y-2">
                <Label htmlFor="calc-amount">Investment Amount (NGN)</Label>
                <Input
                  id="calc-amount"
                  type="number"
                  value={calcAmount}
                  onChange={(e) => setCalcAmount(e.target.value)}
                  min="0"
                  step="1000"
                  className="font-mono tabular-nums"
                />
                {calcAmountNum > 0 && calcAmountNum < MIN_INVESTMENT_NGN && (
                  <p className="text-xs text-destructive dark:text-red-400">
                    Minimum investment is ₦{MIN_INVESTMENT_NGN.toLocaleString()}.
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">
                    Est. Profit (up to 15%)
                  </span>
                  <span className="font-mono tabular-nums text-sm sm:text-base font-semibold text-emerald-700 dark:text-emerald-400">
                    +₦{expectedProfit.toLocaleString()}
                  </span>
                </div>
                <div className="pt-2.5 border-t border-border/60 flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">
                    Total Payout
                  </span>
                  <span className="font-mono tabular-nums text-base sm:text-lg font-semibold text-foreground">
                    ₦{expectedTotal.toLocaleString()}
                  </span>
                </div>
              </div>

              <Button
                className="w-full rounded-full"
                onClick={() => setBuyDialogOpen(true)}
              >
                Invest now
              </Button>
            </div>
          </aside>
        </div>
      </div>

      <Dialog open={buyDialogOpen} onOpenChange={setBuyDialogOpen}>
        <DialogContent className="sm:max-w-md bg-card border-border">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal tracking-tight text-foreground">
              Payment Instructions
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <p className="text-sm text-muted-foreground">
              Please make a Naira transfer to the following account:
            </p>
            <div className="bg-muted/40 p-4 rounded-xl border border-border space-y-3">
              <div className="flex justify-between items-center gap-3">
                <span className="text-sm text-muted-foreground">
                  Account Name:
                </span>
                <span className="font-semibold text-sm text-right text-foreground">
                  MAGNIFY MARKETING
                </span>
              </div>
              <div className="flex justify-between items-center gap-3">
                <span className="text-sm text-muted-foreground">
                  Minimum Transfer Amount:
                </span>
                <span className="font-mono tabular-nums font-semibold text-sm text-right text-foreground">
                  5000 NGN
                </span>
              </div>
              <div className="flex justify-between items-center gap-3">
                <span className="text-sm text-muted-foreground">
                  Account Number:
                </span>
                <span className="font-mono tabular-nums font-semibold text-sm text-foreground">
                  6520702169
                </span>
              </div>
              <div className="flex justify-between items-center gap-3">
                <span className="text-sm text-muted-foreground">Bank:</span>
                <span className="font-semibold text-sm text-foreground">
                  Opay
                </span>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              onClick={() => setBuyDialogOpen(false)}
              className="w-full rounded-full"
            >
              I Understand
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
