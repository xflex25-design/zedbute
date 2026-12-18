import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Loader as Loader2,
  Phone,
  Zap,
  Lock,
  Smartphone,
  CheckCircle2,
  XCircle,
  ArrowRight,
  ShieldCheck,
} from "lucide-react";

import { Navbar } from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { neon, type AuthUser } from "@/integrations/neon/client";
import { callAuthenticatedApi } from "@/lib/r2Upload";
import { toast } from "@/hooks/use-toast";
import { onceApi } from "@/services/onceApi";
import { submitMusicRelease } from "@/services/releaseSubmission";
import {
  clearPendingReleasePayload,
  loadPendingReleasePayload,
  markPendingReleaseCreated,
} from "@/lib/pendingReleaseStorage";

import emailjs from "@emailjs/browser";

const LENCO_PUBLIC_KEY = import.meta.env.VITE_LENCO_PUBLIC_KEY;
const LENCO_WIDGET_SRC = "https://pay.lenco.co/js/v1/inline.js";

interface Profile {
  id: string;
  full_name?: string | null;
  phone_number?: string | null;
}

type PaymentStep = "details" | "method" | "processing" | "success" | "failed";

const paymentMethodLabels: Record<string, string> = {
  verification: "Artist Verification",
  "boomplay-claim": "Boomplay Claim",
  "spotify-claim": "Spotify Claim",
  "playlist-submission": "Playlist Submission",
  promotion: "Promote Release",
  ep: "EP Upload",
  album: "Album Upload",
  release: "Single Upload",
  premium: "Premium Subscription",
};

const defaultAmounts: Record<string, number> = {
  "boomplay-claim": 40,
  "spotify-claim": 40,
  promotion: 20,
  ep: 200,
  album: 500,
  release: 24,
  verification: 260,
  premium: 170,
};

const formatZmwPrice = (zmw: number) => `K${zmw.toFixed(2)} ZMW`;

export default function Payment() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const paymentType = searchParams.get("type") || "release";
  const releaseId = searchParams.get("releaseId");
  const pendingId = searchParams.get("pendingId");
  const promotionId = searchParams.get("promotionId");
  const claimId = searchParams.get("claimId");
  const batchId = searchParams.get("batchId");
  const verificationId = searchParams.get("verificationId");
  const amountParam = searchParams.get("amount");
  const returnUrl = searchParams.get("returnUrl");

  const paymentLabel =
    paymentMethodLabels[paymentType] || "Single Upload";

  const defaultAmount = defaultAmounts[paymentType] || 24;
  const parsedAmount = amountParam ? Number(amountParam) : defaultAmount;
  const paymentAmount =
    paymentType === "release"
      ? defaultAmount
      : Number.isFinite(parsedAmount) && parsedAmount > 0
        ? parsedAmount
        : defaultAmount;

  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [phoneNumber, setPhoneNumber] = useState("");

  const [initializing, setInitializing] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [step, setStep] = useState<PaymentStep>("details");
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [lencoReady, setLencoReady] = useState(
    () => typeof window !== "undefined" && Boolean(window.LencoPay?.getPaid),
  );

  const paymentHandled = useRef(false);

  useEffect(() => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      "script[data-lenco-widget]",
    );

    const handleLoad = () => {
      const ready = Boolean(window.LencoPay?.getPaid);
      console.info("[Lenco] widget script loaded", {
        src: LENCO_WIDGET_SRC,
        getPaidAvailable: ready,
      });
      setLencoReady(ready);
    };

    const handleError = (event: Event) => {
      console.error("[Lenco] widget script failed to load", {
        src: LENCO_WIDGET_SRC,
        event,
      });
      setLencoReady(false);
    };

    if (window.LencoPay?.getPaid) {
      handleLoad();
      return;
    }

    if (!existingScript) {
      const script = document.createElement("script");
      script.src = LENCO_WIDGET_SRC;
      script.async = true;
      script.dataset.lencoWidget = "true";
      script.addEventListener("load", handleLoad);
      script.addEventListener("error", handleError);
      document.body.appendChild(script);
      return () => {
        script.removeEventListener("load", handleLoad);
        script.removeEventListener("error", handleError);
      };
    }

    existingScript.addEventListener("load", handleLoad);
    existingScript.addEventListener("error", handleError);
    return () => {
      existingScript.removeEventListener("load", handleLoad);
      existingScript.removeEventListener("error", handleError);
    };
  }, []);

  useEffect(() => {
    initializePage();
  }, []);

  async function initializePage() {
    try {
      const {
        data: { session },
      } = await neon.auth.getSession();

      if (!session?.user) {
        navigate("/auth");
        return;
      }

      setUser(session.user);

      const { data, error } = await neon
        .from("profiles")
        .select("*")
        .eq("id", session.user.id)
        .single();

      if (error) throw error;

      setProfile(data);

      if (data?.phone_number) {
        setPhoneNumber(data.phone_number);
      }
    } catch (error) {
      console.error(error);
      toast({
        title: "Error",
        description: "Failed to load account information.",
        variant: "destructive",
      });
    } finally {
      setInitializing(false);
    }
  }

  function validatePhone(phone: string) {
    const zambiaPhoneRegex = /^(?:\+260|0)?(95|96|97|76|77)\d{7}$/;
    return zambiaPhoneRegex.test(phone);
  }

  async function savePayment(
    transactionId: string,
    status: "verified" | "pending"
  ) {
    if (!user) return;

    const { error } = await neon
      .from("release_payments")
      .insert({
        user_id: user.id,
        amount: paymentAmount,
        payment_method: "mobile_money",
        phone_number: phoneNumber,
        transaction_id: transactionId,
        status,
        verified_at:
          status === "verified"
            ? new Date().toISOString()
            : null,
      });

    if (error) throw error;
  }

  async function updateReleaseStatus(targetReleaseId: string | null = releaseId) {
    if (!targetReleaseId || !user) return;

    try {
      await callAuthenticatedApi("/api/releases/mark-pending", {
        releaseId: targetReleaseId,
      });
      return;
    } catch (apiErr: any) {
      const status = Number(apiErr?.status || 0);
      const msg = String(apiErr?.message || "");
      const isRouteUnavailable =
        status === 0 ||
        status === 503 ||
        (status === 404 && msg.toLowerCase().includes("api route not found"));
      if (!isRouteUnavailable && status >= 400 && status < 500) {
        console.error("Failed to update release status to pending:", apiErr);
        throw apiErr;
      }
    }

    const { error } = await neon
      .from("music_releases")
      .update({
        status: "pending",
      })
      .eq("id", targetReleaseId)
      .eq("user_id", user.id);

    if (error) {
      console.error("Failed to update release status to pending:", error);
      throw error;
    }
  }

  async function savePromotionPayment(transactionId: string, status: "verified" | "pending") {
    if (!user || !promotionId) return;
    const { error } = await neon.from("promotion_payments").insert({
      promotion_id: promotionId,
      user_id: user.id,
      amount: 20,
      payment_method: "mobile_money",
      transaction_id: transactionId,
      status,
      payment_proof: null,
      verified_at: status === "verified" ? new Date().toISOString() : null,
    });
    if (error) throw error;
    if (status === "verified") {
      await neon.from("promotions").update({ status: "active", start_date: new Date().toISOString().split("T")[0], end_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0] }).eq("id", promotionId);
    }
  }

  async function recordAccountingSnapshot(
    transactionId: string,
    status: "verified" | "pending",
    amountZmw = paymentAmount,
    targetReleaseId: string | null = releaseId
  ) {
    try {
      await onceApi.recordFinancialTransaction({
        transaction_id: transactionId,
        payment_type: paymentType,
        amount_zmw: amountZmw,
        release_id: targetReleaseId || null,
        title: paymentLabel,
        payment_status: status,
      });
    } catch (err) {
      console.warn("[Financial] Failed to record server ZMW/USD snapshot:", err);
    }
  }

  async function handlePaymentSuccess(
    transactionId: string,
    status: "verified" | "pending"
  ): Promise<string | null> {
    try {
      if (paymentType === "promotion") {
        await savePromotionPayment(transactionId, status);
        await recordAccountingSnapshot(transactionId, status, 20);
        if (user) {
          await onceApi.createNotification({
            title: "Promotion Payment Confirmed (K20)",
            message: `Your payment of K20 for release promotion has been confirmed (Tx: ${transactionId}). Your 7-day featured spotlight is active.`,
            type: "payment_confirmation",
            metadata: { transaction_id: transactionId, promotion_id: promotionId, amount: 20 },
          }).catch(() => {});
        }
        toast({
          title: status === "verified" ? "Promotion Activated!" : "Promotion Payment Submitted",
          description: status === "verified" ? "Your release will be featured for 7 days." : "Your promotion will be activated once payment is confirmed.",
        });
        return returnUrl || "/dashboard";
      }

      if (paymentType === "premium") {
        if (user) {
          const plan = searchParams.get("plan") === "yearly" ? "yearly" : "monthly";
          const { error: premiumError } = await neon
            .from("premium_subscriptions")
            .insert({
              user_id: user.id,
              plan,
              amount: paymentAmount,
              payment_status: status,
              status: "pending_approval",
              transaction_id: transactionId,
              phone_number: phoneNumber,
            });
          if (premiumError) throw premiumError;

          await onceApi.createNotification({
            title: `Premium Subscription Confirmed (K${paymentAmount})`,
            message: `Your payment of K${paymentAmount} for ZedBute ${plan} Premium has been confirmed (Tx: ${transactionId}). Features are now being unlocked.`,
            type: "payment_confirmation",
            metadata: { transaction_id: transactionId, plan, amount: paymentAmount },
          }).catch(() => {});
        }
        await recordAccountingSnapshot(transactionId, status, paymentAmount);
        toast({
          title: status === "verified" ? "Payment Received!" : "Payment Submitted",
          description: "Our team will approve your Premium access within 24 hours.",
        });
        return "/premium?subscribed=1";
      }

      const isMusicReleasePayment =
        paymentType === "release" || paymentType === "ep" || paymentType === "album";
      let activeReleaseId = releaseId;
      let resolvedReleaseTitle = "";

      if (isMusicReleasePayment && !activeReleaseId && pendingId) {
        const pendingEntry = loadPendingReleasePayload(pendingId);
        if (pendingEntry?.createdReleaseId) {
          activeReleaseId = pendingEntry.createdReleaseId;
          resolvedReleaseTitle = pendingEntry.payload.title || "";
        } else if (pendingEntry?.payload) {
          const inserted = await submitMusicRelease(pendingEntry.payload);
          activeReleaseId = inserted.id;
          resolvedReleaseTitle = inserted.title || pendingEntry.payload.title || "";
          markPendingReleaseCreated(pendingId, inserted.id);
        } else {
          throw new Error(
            "Your pending release details expired before payment completed. Please submit the form again."
          );
        }
      }

      await savePayment(transactionId, status);
      await recordAccountingSnapshot(transactionId, status, paymentAmount, activeReleaseId);

      if (isMusicReleasePayment && activeReleaseId) {
        await updateReleaseStatus(activeReleaseId);
      }

      if (pendingId) {
        clearPendingReleasePayload(pendingId);
      }

      if (user) {
        const releaseDisplayTitle =
          resolvedReleaseTitle || paymentLabel || "your music release";
        await onceApi.createNotification({
          title: `Payment Confirmed: ${resolvedReleaseTitle || paymentLabel || "Release Submission"}`,
          message: `Payment of K${paymentAmount} for "${releaseDisplayTitle}" was successfully confirmed (Tx: ${transactionId}). Your release is now submitted for distribution review.`,
          type: "payment_confirmation",
          metadata: { transaction_id: transactionId, release_id: activeReleaseId, amount: paymentAmount },
        }).catch(() => {});
      }

      sessionStorage.removeItem("pendingReleasePayment");
      sessionStorage.removeItem("pendingCoverArtName");
      sessionStorage.removeItem("pendingAudioFileName");

      toast({
        title:
          status === "verified"
            ? "Payment Successful"
            : "Payment Submitted",
        description:
          status === "verified"
            ? "Your release is pending review."
            : "Payment confirmation is pending.",
      });

      if (
        isMusicReleasePayment &&
        status === "verified" &&
        activeReleaseId
      ) {
        try {
          let emailTitle = resolvedReleaseTitle;
          if (!emailTitle) {
            const { data: release } = await neon
              .from("music_releases")
              .select("title")
              .eq("id", activeReleaseId)
              .single();
            emailTitle = release?.title || "";
          }

          if (emailTitle && user?.email) {
            emailjs.send(
              "service_m5ipkn6",
              "template_h6m0hkf",
              {
                to_email: user.email,
                title: "Your release has been submitted!",
                message: `Hi,\n\nYour release "${emailTitle}" has been successfully submitted. It will be reviewed and distributed within 2 weeks.\n\nThank you for using ZedBute.`,
              },
              "y6dBkyYNeiQ5-ONrT"
            );
          }
        } catch (e) {
          console.error("Upload confirmation email failed:", e);
        }
      }

      if (paymentType === "verification") {
        sessionStorage.setItem(
          "pendingVerificationPayment",
          "completed"
        );

        if (verificationId) {
          await neon
            .from("artist_verifications")
            .update({ payment_status: "paid", payment_transaction_id: transactionId })
            .eq("id", verificationId);
        }

        return returnUrl || "/verify";
      } else if (
        paymentType === "boomplay-claim" ||
        paymentType === "spotify-claim"
      ) {
        const claimId = searchParams.get("claimId");
        if (claimId && user) {
          const isSpotify = paymentType === "spotify-claim";
          const table = isSpotify ? "spotify_claims" : "boomplay_claims";
          const linkCol = isSpotify ? "spotify_link" : "boomplay_link";
          const paymentStatus: "paid" | "pending" =
            status === "verified" ? "paid" : "pending";

          const { data: claimRow, error: claimErr } = await (neon as any)
            .from(table)
            .select(`id, name, email, ${linkCol}`)
            .eq("id", claimId)
            .eq("user_id", user.id)
            .single();

          if (!claimErr && claimRow) {
            await (neon as any)
              .from(table)
              .update({ payment_status: paymentStatus })
              .eq("id", claimId);

            try {
              await callAuthenticatedApi("/api/emails/claim-instructions", {
                platform: isSpotify ? "spotify" : "boomplay",
                claim_id: claimId,
                to_email: claimRow.email,
                to_name: claimRow.name,
                profile_link: isSpotify ? claimRow.spotify_link : claimRow.boomplay_link,
              });
              await (neon as any)
                .from(table)
                .update({ claim_status: "Instructions Sent" })
                .eq("id", claimId);
            } catch (emailErr) {
              console.warn("[Claim] Failed to send instructions email:", emailErr);
            }
          }
        }

        return (
          returnUrl ||
          (paymentType === "spotify-claim" ? "/spotify-claim" : "/boomplay-claim")
        );
      } else if (paymentType === "playlist-submission") {
        const batchId = searchParams.get("batchId");
        if (batchId && user) {
          const paymentStatus: "paid" | "pending" =
            status === "verified" ? "paid" : "pending";

          const { error: updErr } = await neon
            .from("playlist_submissions")
            .update({ payment_status: paymentStatus })
            .eq("payment_batch_id", batchId);

          if (!updErr) {
            await callAuthenticatedApi("/api/emails/playlist-submission", {
              batchId,
            }).catch((err) => {
              console.warn("[Playlist] Notification email failed:", err);
            });
          }
        }

        return returnUrl || "/playlists?paid=1";
      } else if (paymentType === "promotion") {
        return returnUrl || "/dashboard";
      } else {
        return returnUrl || "/release-success";
      }
    } catch (error) {
      console.error(error);
      toast({
        title: "Error",
        description: "Failed to save payment information.",
        variant: "destructive",
      });
      return null;
    }
  }

  async function verifyLencoPayment(reference: string) {
    console.info("[Lenco] verifying payment reference via backend API", {
      reference,
      endpoint: "/api/payments/verify-lenco",
    });

    const data = await callAuthenticatedApi<{
      status?: string;
      message?: string;
      data?: { status?: string; lencoReference?: string; reference?: string };
    }>("/api/payments/verify-lenco", {
      reference,
      amount: paymentAmount,
      currency: "ZMW",
    });

    const status = String(data?.status ?? data?.data?.status ?? "").toLowerCase();
    console.info("[Lenco] verification response", {
      reference,
      status,
      lencoReference: data?.data?.lencoReference,
    });

    if (!["successful", "pending"].includes(status)) {
      throw new Error(
        data?.message || `Lenco payment verification returned "${status || "unknown"}".`,
      );
    }

    return {
      status: status as "successful" | "pending",
      reference: String(data?.data?.reference ?? reference),
    };
  }

  function getLencoReference(response: LencoPaymentResponse) {
    return response.reference || response.data?.reference;
  }

  async function finishLencoPayment(
    reference: string,
    fallbackStatus: "verified" | "pending",
  ) {
    try {
      const verification = await verifyLencoPayment(reference);
      const status =
        verification.status === "successful" ? "verified" : fallbackStatus;
      const nextUrl = await handlePaymentSuccess(verification.reference, status);

      if (!nextUrl) {
        throw new Error("Payment was verified but could not be saved.");
      }

      setProcessing(false);
      setStep("success");
      goTo(nextUrl);
    } catch (error) {
      console.error("[Lenco] payment completion failed", error);
      setProcessing(false);
      setStep("failed");
      setPaymentError(
        error instanceof Error
          ? error.message
          : "Payment verification failed. Please contact support.",
      );
      toast({
        title: "Payment verification failed",
        description:
          error instanceof Error
            ? error.message
            : "Please contact support with your payment reference.",
        variant: "destructive",
      });
    }
  }

  async function initiatePayment() {
    if (processing) return;

    paymentHandled.current = false;

    if (!user) return;

    if (!phoneNumber.trim()) {
      toast({
        title: "Phone Number Required",
        description: "Please enter your mobile money number.",
        variant: "destructive",
      });
      return;
    }

    if (!validatePhone(phoneNumber)) {
      toast({
        title: "Invalid Phone Number",
        description:
          "Please enter a valid Zambian mobile number.",
        variant: "destructive",
      });
      return;
    }

    if (
      (paymentType === "release" || paymentType === "ep" || paymentType === "album") &&
      !releaseId &&
      pendingId &&
      !loadPendingReleasePayload(pendingId)
    ) {
      const message =
        "Your pending release details could not be found. Please return to the upload form and submit again.";
      toast({ title: "Release details missing", description: message, variant: "destructive" });
      setPaymentError(message);
      setStep("failed");
      return;
    }

    if (!LENCO_PUBLIC_KEY) {
      const message =
        "Lenco public key is not configured. Please contact support.";
      console.error("[Lenco] missing VITE_LENCO_PUBLIC_KEY");
      toast({ title: "Payment unavailable", description: message, variant: "destructive" });
      setPaymentError(message);
      setStep("failed");
      return;
    }

    if (!lencoReady || !window.LencoPay?.getPaid) {
      const message =
        "The Lenco payment widget did not load. Please refresh and try again.";
      console.error("[Lenco] getPaid is unavailable", {
        scriptSrc: LENCO_WIDGET_SRC,
        lencoReady,
      });
      toast({ title: "Payment unavailable", description: message, variant: "destructive" });
      setPaymentError(message);
      setStep("failed");
      return;
    }

    if (!user.email) {
      const message = "A customer email is required to start payment.";
      toast({ title: "Payment unavailable", description: message, variant: "destructive" });
      setPaymentError(message);
      setStep("failed");
      return;
    }

    setStep("processing");
    setPaymentError(null);
    setProcessing(true);

    const safePaymentType = paymentType.replace(/[^a-zA-Z0-9_.-]/g, "-");
    const reference = `zedbute-${safePaymentType}-${crypto.randomUUID()}`;
    const [firstName, ...lastNameParts] = (profile?.full_name || "").trim().split(/\s+/);

    console.info("[Lenco] calling LencoPay.getPaid", {
      reference,
      email: user.email,
      amount: paymentAmount,
      currency: "ZMW",
      channels: ["mobile-money", "card"],
      phone: phoneNumber,
    });

    try {
      window.LencoPay.getPaid({
        key: LENCO_PUBLIC_KEY,
        reference,
        email: user.email,
        amount: paymentAmount,
        currency: "ZMW",
        channels: ["mobile-money", "card"],
        label: `${paymentLabel} - ZedBute`,
        customer: {
          firstName: firstName || undefined,
          lastName: lastNameParts.join(" ") || undefined,
          phone: phoneNumber.replace(/\s+/g, ""),
        },
        onSuccess: async (response) => {
          if (paymentHandled.current) return;
          paymentHandled.current = true;

          const lencoReference = getLencoReference(response);
          console.info("[Lenco] onSuccess fired", {
            response,
            reference: lencoReference,
          });

          if (!lencoReference) {
            setProcessing(false);
            setStep("failed");
            setPaymentError("Lenco did not return a payment reference.");
            return;
          }

          await finishLencoPayment(lencoReference, "verified");
        },
        onClose: () => {
          if (paymentHandled.current) return;
          paymentHandled.current = true;
          console.info("[Lenco] onClose fired", { reference });
          setProcessing(false);
          setStep("failed");
          setPaymentError("The Lenco payment window was closed before completion.");
        },
        onConfirmationPending: async () => {
          if (paymentHandled.current) return;
          paymentHandled.current = true;
          console.info("[Lenco] onConfirmationPending fired", { reference });
          await finishLencoPayment(reference, "pending");
        },
      });
    } catch (err: any) {
      console.error("[Lenco] getPaid threw an error", err);
      toast({
        title: "Payment Error",
        description: err?.message || "Failed to open the Lenco payment widget.",
        variant: "destructive",
      });
      setProcessing(false);
      setStep("failed");
      setPaymentError(
        err?.message || "Failed to open the Lenco payment widget.",
      );
    }
  }

  function retryPayment() {
    setStep("details");
    setPaymentError(null);
  }

  function goTo(url: string) {
    if (/^https?:\/\//i.test(url)) {
      window.location.href = url;
    } else {
      navigate(url);
    }
  }

  if (initializing) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-hero">
        <div className="text-center space-y-3">
          <Loader2 className="h-10 w-10 animate-spin text-primary mx-auto" />
          <p className="text-sm text-muted-foreground">Preparing secure checkout...</p>
        </div>
      </div>
    );
  }

  const isSuccess = step === "success";
  const isFailed = step === "failed";
  const isProcessing = step === "processing";

  return (
    <div className="min-h-screen bg-gradient-hero">
      <Navbar />

      <div className="container mx-auto px-4 pt-20 sm:pt-24 pb-12">
        <div className="max-w-sm sm:max-w-lg mx-auto">
          {!isSuccess && !isFailed && (
            <>
              {/* Step Indicator */}
              <div className="flex items-center justify-center gap-2 mb-6">
                {["details", "method", "processing"].map((s, idx) => {
                  const stepNum = idx + 1;
                  const isActive = step === s;
                  const isPast = ["details", "method", "processing"].indexOf(step) > idx;
                  return (
                    <div key={s} className="flex items-center gap-2">
                      {idx > 0 && (
                        <div className={`h-px w-6 sm:w-8 ${isPast ? "bg-primary" : "bg-border"}`} />
                      )}
                      <div className="flex items-center gap-1.5">
                        <div
                          className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all duration-300 ${
                            isActive
                              ? "bg-primary text-primary-foreground shadow-glow"
                              : isPast
                                ? "bg-primary/20 text-primary border border-primary/30"
                                : "bg-muted text-muted-foreground border border-border"
                          }`}
                        >
                          {isPast ? <CheckCircle2 className="h-4 w-4" /> : stepNum}
                        </div>
                        <span className={`text-xs font-medium hidden sm:inline ${isActive ? "text-foreground" : "text-muted-foreground"}`}>
                          {s === "details" ? "Details" : s === "method" ? "Method" : "Processing"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          <div
            className={`rounded-2xl border shadow-card transition-all duration-500 ${
              isSuccess
                ? "border-foreground/40 bg-card backdrop-blur-md"
                : isFailed
                  ? "border-destructive/50 bg-card backdrop-blur-md"
                  : "border-border bg-card backdrop-blur-sm"
            }`}
          >
            {isSuccess ? (
              /* SUCCESS STATE */
              <div className="p-8 sm:p-10 text-center space-y-5">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-foreground text-background mb-2">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-2">Payment Successful!</h2>
                      <p className="text-muted-foreground text-sm sm:text-base">
                        Your <span className="text-foreground font-semibold">{paymentLabel}</span> payment of <span className="text-foreground font-semibold">{formatZmwPrice(paymentAmount)}</span> has been confirmed.
                      </p>
                </div>
                <div className="rounded-xl bg-muted/50 border border-border p-4 text-left space-y-2">
                  <div className="flex items-center gap-2 text-sm text-foreground">
                    <ShieldCheck className="h-4 w-4 text-foreground" />
                    <span>Transaction secured with 256-bit encryption</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Reference: <span className="text-foreground font-mono">{paymentType}-{crypto.randomUUID().slice(0, 8)}</span>
                  </p>
                </div>
                <Button
                  className="w-full h-12 font-semibold"
                  onClick={() => goTo(returnUrl || "/dashboard")}
                >
                  Go to Dashboard
                  <ArrowRight className="h-4 w-4 ml-2" />
                </Button>
              </div>
            ) : isFailed ? (
              /* FAILED STATE */
              <div className="p-8 sm:p-10 text-center space-y-5">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-destructive text-destructive-foreground mb-2">
                  <XCircle className="h-8 w-8" />
                </div>
                <div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-2">Payment Cancelled</h2>
                  <p className="text-muted-foreground text-sm sm:text-base">
                    {paymentError || "Something went wrong with your payment."}
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-3">
                  <Button
                    className="flex-1 h-12 font-semibold"
                    onClick={retryPayment}
                  >
                    Try Again
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1 h-12"
                    onClick={() => navigate("/contact")}
                  >
                    Contact Support
                  </Button>
                </div>
              </div>
            ) : isProcessing ? (
              /* PROCESSING STATE */
              <div className="p-8 sm:p-10 text-center space-y-5">
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 mb-2">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
                <div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-2">Processing Payment</h2>
                  <p className="text-muted-foreground text-sm sm:text-base">
                    Securing connection and authorizing transaction...
                  </p>
                </div>
                <div className="rounded-xl bg-muted/50 border border-border p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-5 h-5 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                    <span className="text-sm text-foreground">Connecting to payment gateway...</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-5 h-5 rounded-full border-2 border-border" />
                    <span className="text-sm text-muted-foreground">Waiting for confirmation...</span>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Please do not close this window. Check your phone for the Mobile Money PIN prompt.
                </p>
              </div>
            ) : (
              /* MAIN PAYMENT FORM */
              <>
                <div className="p-6 sm:p-8">
                  {/* Header */}
                  <div className="text-center mb-6">
                    <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-primary/10 mb-3">
                      <Lock className="h-6 w-6 text-primary" />
                    </div>
                    <h1 className="text-xl sm:text-2xl font-bold text-foreground">
                      {paymentLabel} Payment
                    </h1>
                    <p className="text-3xl sm:text-4xl font-bold text-foreground mt-2 tracking-tight">
                      {formatZmwPrice(paymentAmount)}
                    </p>
                  </div>

                  {/* Trust Badges */}
                  <div className="flex flex-wrap items-center justify-center gap-2 mb-6">
                    <span className="inline-flex items-center gap-1.5 text-xs bg-muted text-foreground border border-border rounded-full px-3 py-1.5 font-semibold">
                      <Smartphone className="h-3.5 w-3.5" /> MTN MoMo
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-xs bg-muted text-foreground border border-border rounded-full px-3 py-1.5 font-semibold">
                      <Smartphone className="h-3.5 w-3.5" /> Airtel Money
                    </span>
                  </div>

                  {/* Security Notice */}
                  <div className="flex items-center justify-center gap-2 mb-6 text-xs text-muted-foreground">
                    <Lock className="h-3.5 w-3.5" />
                    <span>Secured & Encrypted Local Payments</span>
                  </div>

                  {/* Mobile Money Form */}
                  <div className="space-y-2 mb-6">
                    <Label htmlFor="phone" className="flex items-center gap-2 text-sm font-medium text-foreground">
                      <Phone className="h-4 w-4 text-muted-foreground" />
                      Phone Number
                    </Label>
                    <Input
                      id="phone"
                      type="tel"
                      placeholder="097 123 4567"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      className="h-12"
                    />
                    <p className="text-xs text-muted-foreground">
                      Enter the number linked to your mobile money account.
                    </p>
                  </div>

                  {/* CTA Button */}
                  <Button
                    className="w-full h-12 text-base font-semibold transition-all duration-200 hover:scale-[1.01] active:scale-[0.98] disabled:opacity-70 disabled:cursor-not-allowed"
                    size="lg"
                    disabled={processing}
                    onClick={initiatePayment}
                  >
                    {processing ? (
                      <>
                        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                        Securing connection...
                      </>
                    ) : (
                      <>
                        <Zap className="mr-2 h-5 w-5" />
                        Pay {formatZmwPrice(paymentAmount)}
                      </>
                    )}
                  </Button>
                </div>
              </>
            )}
          </div>

          {/* Bottom Trust Line */}
          {!isSuccess && !isFailed && (
            <div className="mt-6 text-center space-y-2">
              <div className="flex items-center justify-center gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-foreground/70" />
                  SSL Encrypted
                </span>
                <span className="flex items-center gap-1">
                  <Lock className="h-3.5 w-3.5 text-foreground/70" />
                  Secure Checkout
                </span>
              </div>
                <p className="text-xs text-muted-foreground">
                  Powered by{" "}
                  <span className="text-foreground font-medium">
                    Lenco
                </span>
                {" "}— Trusted by 10,000+ businesses
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}