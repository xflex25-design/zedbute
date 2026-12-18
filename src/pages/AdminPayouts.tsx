import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { neon } from "@/integrations/neon/client";
import { callAuthenticatedApi, callAuthenticatedGet } from "@/lib/r2Upload";
import { AdminWorkspaceLayout } from "@/components/AdminWorkspaceLayout";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Loader2,
  CheckCircle2,
  XCircle,
  Smartphone,
  Wallet,
  Coins,
} from "lucide-react";

type Payout = {
  id: string;
  user_id: string;
  amount: number;
  payment_method: "MTN_MOMO" | "AIRTEL_MONEY";
  phone_number: string;
  account_name: string;
  status: "pending" | "completed" | "rejected";
  rejection_reason: string | null;
  created_at: string;
  profiles: { full_name: string | null; email: string } | null;
};

const statusBadge = (status: string) => {
  switch (status) {
    case "completed":
      return <Badge className="bg-black text-white dark:bg-white dark:text-black border-black dark:border-white">Completed</Badge>;
    case "pending":
      return <Badge variant="secondary" className="border-neutral-200 dark:border-neutral-800">Pending</Badge>;
    case "rejected":
      return <Badge variant="destructive">Rejected</Badge>;
    default:
      return <Badge variant="outline">{status}</Badge>;
  }
};

const AdminPayouts = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [processing, setProcessing] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Payout | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // Credit wallet form
  const [creditEmail, setCreditEmail] = useState("");
  const [creditAmount, setCreditAmount] = useState("");
  const [crediting, setCrediting] = useState(false);

  useEffect(() => {
    const init = async () => {
      const {
        data: { session },
      } = await neon.auth.getSession();
      if (!session) {
        navigate("/auth");
        return;
      }
      const { data: roles } = await neon
        .from("user_roles")
        .select("role")
        .eq("user_id", session.user.id);
      let admin = !!roles?.some((r: { role: string }) => r.role === "admin");
      if (!admin) {
        try {
          const statusRes = await callAuthenticatedGet<{ isAdmin?: boolean }>("/api/auth/admin-status");
          admin = Boolean(statusRes?.isAdmin);
        } catch {
          // Keep false if unreachable
        }
      }
      setIsAdmin(admin);
      if (admin) await loadPayouts();
      else setLoading(false);
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  async function loadPayouts() {
    setLoading(true);
    const { data, error } = await neon
      .from("payout_requests")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      toast({ title: "Failed to load payouts", description: error.message, variant: "destructive" });
      setLoading(false);
      return;
    }

    const rows = (data ?? []) as any[];
    const userIds = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
    let profileMap = new Map<string, { full_name: string | null; email: string }>();

    if (userIds.length > 0) {
      const { data: profilesData } = await neon
        .from("profiles")
        .select("id, full_name, email")
        .in("id", userIds);
      profileMap = new Map(
        (profilesData ?? []).map((pr: any) => [
          pr.id,
          { full_name: pr.full_name ?? null, email: pr.email ?? "" },
        ])
      );
    }

    setPayouts(
      rows.map((r) => ({
        ...r,
        profiles: profileMap.get(r.user_id) ?? null,
      })) as Payout[]
    );
    setLoading(false);
  }

  const visible = payouts.filter((p) => (filter === "pending" ? p.status === "pending" : true));
  const pendingTotal = payouts
    .filter((p) => p.status === "pending")
    .reduce((sum, p) => sum + (p.amount || 0), 0);

  async function markPaid(p: Payout) {
    setProcessing(p.id);
    try {
      await callAuthenticatedApi("/api/admin/payouts/complete", {
        payoutRequestId: p.id,
      });
      toast({ title: "Marked as paid", description: `K${p.amount.toFixed(2)} sent to ${p.account_name}.` });
      await loadPayouts();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast({ title: "Action failed", description: message, variant: "destructive" });
    } finally {
      setProcessing(null);
    }
  }

  function openRejectModal(p: Payout) {
    setRejectTarget(p);
    setRejectReason("");
  }

  async function confirmRejectPayout() {
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      toast({ title: "Reason required", description: "Please provide a rejection reason.", variant: "destructive" });
      return;
    }
    const target = rejectTarget;
    setProcessing(target.id);
    try {
      await callAuthenticatedApi("/api/admin/payouts/complete", {
        payoutRequestId: target.id,
        rejectionReason: rejectReason.trim(),
      });
      toast({ title: "Payout rejected", description: `${target.account_name}'s request was rejected.` });
      setRejectTarget(null);
      setRejectReason("");
      await loadPayouts();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast({ title: "Action failed", description: message, variant: "destructive" });
    } finally {
      setProcessing(null);
    }
  }

  async function creditWallet() {
    const parsed = parseFloat(creditAmount);
    if (!creditEmail.trim() || !parsed || parsed <= 0) {
      toast({ title: "Invalid input", description: "Enter the artist's email and an amount greater than 0.", variant: "destructive" });
      return;
    }
    setCrediting(true);
    try {
      const { data: profile, error: profileError } = await neon
        .from("profiles")
        .select("id, full_name")
        .eq("email", creditEmail.trim().toLowerCase())
        .maybeSingle();
      if (profileError) throw profileError;
      if (!profile) {
        toast({ title: "Artist not found", description: "No user with that email.", variant: "destructive" });
        return;
      }
      await callAuthenticatedApi("/api/admin/wallets/credit", {
        userId: profile.id,
        amount: parsed,
      });
      toast({
        title: "Wallet credited",
        description: `Added K${parsed.toFixed(2)} to ${profile.full_name ?? creditEmail}.`,
      });
      setCreditEmail("");
      setCreditAmount("");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast({ title: "Credit failed", description: message, variant: "destructive" });
    } finally {
      setCrediting(false);
    }
  }

  return (
    <>
      <Helmet>
        <title>ZedBute | Admin — Payouts</title>
      </Helmet>

      <AdminWorkspaceLayout
        activeRoute="payouts"
        breadcrumb="Admin Console / Finance & Plans / Payouts & Accounting"
        isLoading={isAdmin === null}
        isDenied={isAdmin === false}
      >
        <div className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-neutral-200 dark:border-neutral-800">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center shrink-0 mt-0.5">
                <Wallet className="h-5 w-5 text-black dark:text-white" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Payouts &amp; Accounting</h1>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
                  Review withdrawal requests and credit artist royalty wallets.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant={filter === "pending" ? "default" : "outline"}
                size="sm"
                className="rounded-md"
                onClick={() => setFilter("pending")}
              >
                Pending ({payouts.filter((p) => p.status === "pending").length})
              </Button>
              <Button
                variant={filter === "all" ? "default" : "outline"}
                size="sm"
                className="rounded-md"
                onClick={() => setFilter("all")}
              >
                All ({payouts.length})
              </Button>
            </div>
          </div>

          {/* Summary + credit wallet */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="rounded-md bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2 text-black dark:text-white">
                  <Wallet className="h-5 w-5 text-black dark:text-white" />
                  Pending Payouts
                </CardTitle>
                <CardDescription>
                  {payouts.filter((p) => p.status === "pending").length} awaiting payment
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold text-black dark:text-white tabular-nums">K{pendingTotal.toFixed(2)}</p>
              </CardContent>
            </Card>

            <Card className="rounded-md bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2 text-black dark:text-white">
                  <Coins className="h-5 w-5 text-black dark:text-white" />
                  Credit Artist Wallet
                </CardTitle>
                <CardDescription>
                  Load earned royalties into an artist's balance (ZMK)
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    placeholder="artist@email.com"
                    value={creditEmail}
                    onChange={(e) => setCreditEmail(e.target.value)}
                    className="h-10 rounded-md"
                  />
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Amount (K)"
                    value={creditAmount}
                    onChange={(e) => setCreditAmount(e.target.value)}
                    className="h-10 rounded-md"
                  />
                </div>
                <Button
                  onClick={creditWallet}
                  disabled={crediting}
                  className="w-full h-10 font-semibold rounded-md"
                >
                  {crediting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Coins className="h-4 w-4 mr-2" />}
                  Credit Wallet
                </Button>
              </CardContent>
            </Card>
          </div>

          {/* Payout list */}
          {loading ? (
            <p className="text-center text-neutral-500 py-10">
              <Loader2 className="h-6 w-6 animate-spin mx-auto" />
            </p>
          ) : visible.length === 0 ? (
            <p className="text-center text-neutral-500 py-10">No payout requests here.</p>
          ) : (
            <div className="space-y-4">
              {visible.map((p) => (
                <Card key={p.id} className="rounded-md bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800">
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <CardTitle className="text-base text-foreground">
                          {p.account_name}
                        </CardTitle>
                        <CardDescription>
                          {p.profiles?.email ?? "Unknown email"} |{" "}
                          {new Date(p.created_at).toLocaleString()}
                        </CardDescription>
                      </div>
                      {statusBadge(p.status)}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                      <div>
                        <p className="text-muted-foreground text-xs">Amount</p>
                        <p className="font-semibold text-foreground">K{p.amount.toFixed(2)}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground text-xs">Method</p>
                        <p className="text-foreground flex items-center gap-1">
                          <Smartphone className="h-4 w-4" />
                          {p.payment_method === "MTN_MOMO" ? "MTN MoMo" : "Airtel Money"}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground text-xs">Phone</p>
                        <p className="text-foreground">{p.phone_number}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground text-xs">SIM Name</p>
                        <p className="text-foreground">{p.account_name}</p>
                      </div>
                    </div>

                    {p.rejection_reason && (
                      <p className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-2">
                        Reason: {p.rejection_reason}
                      </p>
                    )}

                    {p.status === "pending" && (
                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <Button
                          onClick={() => markPaid(p)}
                          disabled={processing === p.id}
                          className="flex-1 h-10"
                        >
                          {processing === p.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <>
                              <CheckCircle2 className="h-4 w-4 mr-1" /> Mark as Paid
                            </>
                          )}
                        </Button>
                        <Button
                          variant="destructive"
                          onClick={() => openRejectModal(p)}
                          disabled={processing === p.id}
                          className="flex-1 h-10 rounded-md"
                        >
                          <XCircle className="h-4 w-4 mr-1" /> Reject
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </AdminWorkspaceLayout>

      <Dialog open={Boolean(rejectTarget)} onOpenChange={(open) => !open && setRejectTarget(null)}>
        <DialogContent className="max-w-md rounded-md border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-black dark:text-white">
          <DialogHeader>
            <DialogTitle>Reject Payout Request</DialogTitle>
            <DialogDescription className="text-xs text-neutral-600 dark:text-neutral-400">
              {rejectTarget
                ? `Explain why ${rejectTarget.account_name}'s K${rejectTarget.amount.toFixed(2)} payout is rejected (visible to the artist).`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="payout-reject-reason" className="text-xs font-semibold">
              Rejection Reason
            </Label>
            <Textarea
              id="payout-reject-reason"
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Mobile money number could not be verified..."
            />
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              className="rounded-md"
              onClick={() => setRejectTarget(null)}
              disabled={Boolean(processing)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="rounded-md"
              onClick={confirmRejectPayout}
              disabled={Boolean(processing)}
            >
              {processing ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
              Confirm Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default AdminPayouts;
