import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { neon } from "@/integrations/neon/client";
import { callAuthenticatedApi, callAuthenticatedGet } from "@/lib/r2Upload";
import { AdminWorkspaceLayout } from "@/components/AdminWorkspaceLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Crown, Loader as Loader2, Check, Clock } from "lucide-react";

type PremiumSub = {
  id: string;
  user_id: string;
  plan: string;
  amount: number;
  payment_status: string;
  status: string;
  transaction_id: string | null;
  phone_number: string | null;
  approved_at: string | null;
  expires_at: string | null;
  created_at: string;
  full_name?: string;
  email?: string;
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const statusBadge = (status: string) => {
  switch (status) {
    case "approved":
      return <Badge className="bg-black text-white dark:bg-white dark:text-black border-black dark:border-white">Approved</Badge>;
    case "pending_approval":
      return <Badge variant="secondary" className="border-neutral-200 dark:border-neutral-800">Pending Approval</Badge>;
    default:
      return <Badge className="bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800">{status}</Badge>;
  }
};

const AdminPremium = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [subs, setSubs] = useState<PremiumSub[]>([]);
  const [approving, setApproving] = useState<string | null>(null);

  const loadSubs = async () => {
    setLoading(true);
    const { data, error } = await neon
      .from("premium_subscriptions")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      toast({ title: "Failed to load subscriptions", description: error.message, variant: "destructive" });
      setLoading(false);
      return;
    }

    const rows = (data ?? []) as PremiumSub[];
    const userIds = [...new Set(rows.map((r) => r.user_id))];
    if (userIds.length > 0) {
      const { data: profiles } = await neon
        .from("profiles")
        .select("id, full_name, email")
        .in("id", userIds);
      const byId = new Map((profiles ?? []).map((p: any) => [p.id, p]));
      rows.forEach((r) => {
        const p: any = byId.get(r.user_id);
        r.full_name = p?.full_name;
        r.email = p?.email;
      });
    }
    setSubs(rows);
    setLoading(false);
  };

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await neon.auth.getSession();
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
      if (admin) await loadSubs();
      else setLoading(false);
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  const approve = async (sub: PremiumSub) => {
    setApproving(sub.id);
    try {
      await callAuthenticatedApi("/api/admin/premium/approve", {
        subscriptionId: sub.id,
      });
      toast({
        title: "Premium approved",
        description: `${sub.full_name || sub.email || "Subscriber"} now has ${sub.plan} access.`,
      });
      await loadSubs();
    } catch (err) {
      toast({
        title: "Approval failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setApproving(null);
    }
  };

  const pending = subs.filter((s) => s.status === "pending_approval");
  const processed = subs.filter((s) => s.status !== "pending_approval");

  const SubCard = ({ sub }: { sub: PremiumSub }) => (
    <Card data-testid={`premium-sub-${sub.id}`} className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
      <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-semibold truncate text-black dark:text-white">{sub.full_name || "Unknown"}</p>
            {statusBadge(sub.status)}
            <Badge variant="outline" className="capitalize">{sub.plan}</Badge>
          </div>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 truncate">{sub.email || sub.user_id}</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            K{Number(sub.amount).toFixed(2)} | {sub.payment_status} | requested {fmtDate(sub.created_at)}
            {sub.phone_number && ` | ${sub.phone_number}`}
            {sub.status === "approved" && sub.expires_at && ` | expires ${fmtDate(sub.expires_at)}`}
          </p>
        </div>
        {sub.status === "pending_approval" && (
          <Button
            size="sm"
            className="shrink-0 rounded-md bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
            data-testid={`approve-${sub.id}`}
            disabled={approving === sub.id}
            onClick={() => approve(sub)}
          >
            {approving === sub.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Check className="h-4 w-4 mr-1" /> Approve</>}
          </Button>
        )}
      </CardContent>
    </Card>
  );

  return (
    <AdminWorkspaceLayout
      activeRoute="premium"
      breadcrumb="Admin Console / Finance & Plans / Premium Subs"
      isLoading={loading}
      isDenied={!loading && !isAdmin}
    >
      <Helmet><title>Premium Subscribers | ZedBute Admin</title></Helmet>
      <div className="space-y-8" data-testid="admin-premium-page">
        <div className="flex items-start gap-3 pb-5 border-b border-neutral-200 dark:border-neutral-800">
          <div className="h-10 w-10 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center shrink-0 mt-0.5">
            <Crown className="h-5 w-5 text-black dark:text-white" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Premium Subscribers</h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
              Review and approve artist premium membership requests.
            </p>
          </div>
        </div>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold flex items-center gap-2 tabular-nums">
            <Clock className="h-5 w-5 text-black dark:text-white" /> Pending approval ({pending.length})
          </h2>
          {pending.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">No pending subscriptions.</p>
          ) : (
            <div className="space-y-3">{pending.map((s) => <SubCard key={s.id} sub={s} />)}</div>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold tabular-nums">Processed ({processed.length})</h2>
          {processed.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">No processed subscriptions yet.</p>
          ) : (
            <div className="space-y-3">{processed.map((s) => <SubCard key={s.id} sub={s} />)}</div>
          )}
        </section>
      </div>
    </AdminWorkspaceLayout>
  );
};

export default AdminPremium;
