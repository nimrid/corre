/**
 * PAJ Session Setup Modal
 * 
 * Modal component that handles PAJ Ramp session initialization and OTP verification.
 * Automatically shown when a user needs to set up their session.
 */

import { useState, useEffect, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2, Mail, KeyRound, CheckCircle2 } from "lucide-react";
import { initiateSession, verifySession } from "@/services/pajSessionManager";
import { usePrivy } from "@privy-io/react-auth";
import { getOtpPending, getRemoteSession, getStoredOtp, storeOtp, clearStoredOtp, upsertRemoteSession } from "@/services/pajSessionManager";

interface PajSessionModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: (token: string) => void;
    userEmail: string;
}

export function PajSessionModal({ isOpen, onClose, onSuccess, userEmail }: PajSessionModalProps) {
    const { user } = usePrivy();
    const privyUserId = user?.id;

    const [step, setStep] = useState<"initiate" | "verify" | "success">("initiate");
    const [otp, setOtp] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [countdown, setCountdown] = useState(0);
    const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Clear pending success timer on close or unmount
    useEffect(() => {
        if (!isOpen && successTimerRef.current) {
            clearTimeout(successTimerRef.current);
            successTimerRef.current = null;
        }
        return () => {
            if (successTimerRef.current) {
                clearTimeout(successTimerRef.current);
                successTimerRef.current = null;
            }
        };
    }, [isOpen]);

    // Reset state when modal opens
    useEffect(() => {
        let cancelled = false;

        const run = async () => {
            if (!isOpen) return;

            const localOtpPending = getOtpPending(userEmail);
            const localStoredOtp = getStoredOtp(userEmail);

            let remoteOtpPending = false;

            if (privyUserId) {
                const remote = await getRemoteSession(privyUserId);
                remoteOtpPending = Boolean(remote?.otpPending);
            }

            if (cancelled) return;

            setStep(remoteOtpPending || localOtpPending ? "verify" : "initiate");
            setOtp(localStoredOtp || "");
            setError("");
            setCountdown(0);
        };

        run();
        return () => {
            cancelled = true;
        };
    }, [isOpen, privyUserId, userEmail]);

    useEffect(() => {
        if (!isOpen) return;
        if (!userEmail) return;
        if (otp) {
            storeOtp(userEmail, otp);
        } else {
            clearStoredOtp(userEmail);
        }
    }, [otp, userEmail, isOpen]);

    // Countdown timer for resend
    useEffect(() => {
        if (countdown > 0) {
            const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
            return () => clearTimeout(timer);
        }
    }, [countdown]);

    const handleInitiate = async () => {
        setLoading(true);
        setError("");

        try {
            await initiateSession(userEmail);
            setStep("verify");
            setCountdown(60); // 60 second cooldown before resend

            if (privyUserId) {
                await upsertRemoteSession(privyUserId, {
                    email: userEmail,
                    otpPending: true,
                });
            }
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : "Failed to send OTP. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    const handleVerify = async () => {
        if (!otp || otp.trim().length < 4) {
            setError("Please enter a valid OTP code");
            return;
        }

        setLoading(true);
        setError("");

        try {
            const token = await verifySession(userEmail, otp);
            setStep("success");

            if (privyUserId) {
                await upsertRemoteSession(privyUserId, {
                    email: userEmail,
                    sessionToken: token,
                    otpPending: false,
                    clearOtp: true,
                });
            }
            
            // Auto-close and trigger success after a brief delay
            if (successTimerRef.current) {
                clearTimeout(successTimerRef.current);
            }
            successTimerRef.current = setTimeout(() => {
                successTimerRef.current = null;
                onSuccess(token);
                onClose();
            }, 1500);
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : "Invalid OTP. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    const handleResend = () => {
        setOtp("");
        setError("");
        handleInitiate();
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !loading) onClose(); }}>
            <DialogContent className="sm:max-w-md bg-card border-border">
                <DialogHeader>
                    <DialogTitle className="font-serif text-2xl font-normal tracking-tight">
                        {step === "initiate" && "Setup PAJ Ramp Session"}
                        {step === "verify" && "Enter Verification Code"}
                        {step === "success" && "Session Verified!"}
                    </DialogTitle>
                    <DialogDescription className="text-sm text-muted-foreground">
                        {step === "initiate" && `We'll send a verification code to ${userEmail}`}
                        {step === "verify" && "Check your email for the verification code"}
                        {step === "success" && "You can now use PAJ Ramp features"}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-4">
                    {step === "initiate" && (
                        <div className="space-y-4">
                            <div className="flex items-center gap-3 p-4 bg-secondary/50 border border-border rounded-xl">
                                <Mail className="w-5 h-5 text-primary shrink-0" />
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium text-foreground">Email Address</p>
                                    <p className="text-xs text-muted-foreground truncate">{userEmail}</p>
                                </div>
                            </div>

                            <Button 
                                onClick={handleInitiate} 
                                disabled={loading}
                                className="w-full rounded-full"
                                size="lg"
                            >
                                {loading ? (
                                    <>
                                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                        Sending Code...
                                    </>
                                ) : (
                                    <>
                                        <Mail className="w-4 h-4 mr-2" />
                                        Send Verification Code
                                    </>
                                )}
                            </Button>
                        </div>
                    )}

                    {step === "verify" && (
                        <div className="space-y-4">
                            <div className="space-y-2">
                                <label htmlFor="otp" className="text-sm font-medium text-foreground flex items-center gap-2">
                                    <KeyRound className="w-4 h-4 text-muted-foreground" />
                                    Verification Code
                                </label>
                                <input
                                    id="otp"
                                    type="text"
                                    inputMode="numeric"
                                    autoComplete="one-time-code"
                                    value={otp}
                                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                                    placeholder="Enter 4-6 digit code"
                                    className="w-full px-4 py-3 bg-background text-foreground border border-border rounded-xl text-center font-mono tabular-nums text-xl tracking-[0.25em] placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                                    maxLength={6}
                                    autoFocus
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && otp.length >= 4) {
                                            handleVerify();
                                        }
                                    }}
                                />
                            </div>

                            <Button 
                                onClick={handleVerify} 
                                disabled={loading || otp.length < 4}
                                className="w-full rounded-full"
                                size="lg"
                            >
                                {loading ? (
                                    <>
                                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                        Verifying...
                                    </>
                                ) : (
                                    "Verify Code"
                                )}
                            </Button>

                            <Button 
                                onClick={handleResend}
                                disabled={countdown > 0 || loading}
                                variant="outline"
                                className="w-full rounded-full"
                            >
                                {countdown > 0 ? `Resend in ${countdown}s` : "Resend Code"}
                            </Button>
                        </div>
                    )}

                    {step === "success" && (
                        <div className="text-center py-6 space-y-4">
                            <div className="w-16 h-16 bg-emerald-500/10 border border-emerald-500/20 rounded-full flex items-center justify-center mx-auto">
                                <CheckCircle2 className="w-8 h-8 text-emerald-700 dark:text-emerald-400" />
                            </div>
                            <div>
                                <p className="font-serif text-xl font-normal text-foreground">Verification Successful!</p>
                                <p className="text-sm text-muted-foreground mt-1">
                                    Your session is now active
                                </p>
                            </div>
                        </div>
                    )}

                    {error && (
                        <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-xl">
                            <p className="text-sm text-destructive dark:text-red-400">{error}</p>
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
