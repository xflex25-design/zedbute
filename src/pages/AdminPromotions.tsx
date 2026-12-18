import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { neon } from "@/integrations/neon/client";
import { callAuthenticatedGet, handleCoverImageError } from "@/lib/r2Upload";
import { AdminWorkspaceLayout } from "@/components/AdminWorkspaceLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { CheckCircle, XCircle, Eye, Megaphone } from "lucide-react";

const AdminPromotions = () => {
  const navigate = useNavigate();
  const [promotions, setPromotions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);

  const checkAdmin = async () => {
    const { data: { session } } = await neon.auth.getSession();
    if (!session?.user) {
      navigate("/auth");
      return;
    }
    const { data } = await neon.from("user_roles").select("role").eq("user_id", session.user.id).eq("role", "admin").maybeSingle();
    let admin = Boolean(data);
    if (!admin) {
      try {
        const statusRes = await callAuthenticatedGet<{ isAdmin?: boolean }>("/api/auth/admin-status");
        admin = Boolean(statusRes?.isAdmin);
      } catch {
        // Keep false if unreachable
      }
    }
    setIsAdmin(admin);
    if (admin) {
      loadPromotions();
    } else {
      setLoading(false);
    }
  };

  const loadPromotions = async () => {
    const { data: promoRows } = await neon.from("promotions").select("*").order("created_at", { ascending: false });
    const rows = promoRows ?? [];
    const releaseIds = [...new Set(rows.map((r: any) => r.release_id).filter(Boolean))];
    const promoIds = rows.map((r: any) => r.id).filter(Boolean);

    const [{ data: releasesData }, { data: paymentsData }] = await Promise.all([
      releaseIds.length > 0
        ? neon.from("music_releases").select("id, title, artist_name, cover_art_url").in("id", releaseIds)
        : Promise.resolve({ data: [] as any[] }),
      promoIds.length > 0
        ? neon.from("promotion_payments").select("*").in("promotion_id", promoIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const releaseMap = new Map((releasesData ?? []).map((r: any) => [r.id, r]));
    const paymentMap = new Map<string, any[]>();
    for (const pay of paymentsData ?? []) {
      const list = paymentMap.get(pay.promotion_id) ?? [];
      list.push(pay);
      paymentMap.set(pay.promotion_id, list);
    }

    setPromotions(
      rows.map((p: any) => ({
        ...p,
        music_releases: releaseMap.get(p.release_id) ?? null,
        promotion_payments: paymentMap.get(p.id) ?? [],
      }))
    );
    setLoading(false);
  };

  const updateStatus = async (id: string, status: string) => {
    const { error } = await neon.from("promotions").update({ status }).eq("id", id);
    if (error) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Updated", description: `Promotion marked as ${status}` });
      loadPromotions();
    }
  };

  useEffect(() => {
    checkAdmin();
  }, []);

  return (
    <AdminWorkspaceLayout
      activeRoute="promotions"
      breadcrumb="Admin Console / Finance & Plans / Promotions"
      isLoading={isAdmin === null}
      isDenied={isAdmin === false}
    >
      <div className="space-y-6">
        <div className="flex items-start gap-3 pb-5 border-b border-neutral-200 dark:border-neutral-800">
          <div className="h-10 w-10 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center shrink-0 mt-0.5">
            <Megaphone className="h-5 w-5 text-black dark:text-white" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Manage Promotions</h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
              Review, activate, or reject artist release promotion campaigns.
            </p>
          </div>
        </div>
        <Card className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
          <CardHeader>
            <CardTitle>All Promotion Requests</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="text-sm text-muted-foreground">Loading...</p>
            ) : promotions.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-10">No promotions yet</p>
            ) : (
              <Table>
<thead>
                   <TableRow>
                     <TableHead className="hidden sm:table-cell">Release</TableHead>
                     <TableHead>Amount</TableHead>
                     <TableHead className="hidden sm:table-cell">Payment</TableHead>
                     <TableHead>Status</TableHead>
                     <TableHead className="hidden sm:table-cell">Date</TableHead>
                     <TableHead>Actions</TableHead>
                   </TableRow>
                 </thead>
<TableBody>
                   {promotions.map((p) => (
                     <TableRow key={p.id}>
                       <TableCell className="sm:hidden">
                         <div className="flex items-center gap-2">
                           {p.music_releases?.cover_art_url ? (
                             <img src={p.music_releases.cover_art_url} alt={p.music_releases.title} onError={(e) => handleCoverImageError(e)} className="w-8 h-8 rounded-md object-cover border border-neutral-200 dark:border-neutral-800" />
                           ) : (
                             <div className="w-8 h-8 rounded-md bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex items-center justify-center"><Eye className="h-4 w-4" /></div>
                           )}
                           <div>
                             <p className="text-sm font-medium">{p.music_releases?.title || "Unknown"}</p>
                             <p className="text-xs text-neutral-500 dark:text-neutral-400">{p.music_releases?.artist_name}</p>
                           </div>
                         </div>
                       </TableCell>
                       <TableCell className="hidden sm:table-cell">
                         <div className="flex items-center gap-2">
                           {p.music_releases?.cover_art_url ? (
                             <img src={p.music_releases.cover_art_url} alt={p.music_releases.title} onError={(e) => handleCoverImageError(e)} className="w-8 h-8 rounded-md object-cover border border-neutral-200 dark:border-neutral-800" />
                           ) : (
                             <div className="w-8 h-8 rounded-md bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex items-center justify-center"><Eye className="h-4 w-4" /></div>
                           )}
                           <div>
                             <p className="text-sm font-medium">{p.music_releases?.title || "Unknown"}</p>
                             <p className="text-xs text-neutral-500 dark:text-neutral-400">{p.music_releases?.artist_name}</p>
                           </div>
                         </div>
                       </TableCell>
                       <TableCell className="text-sm font-medium">K{p.amount.toFixed(2)}</TableCell>
                       <TableCell className="hidden sm:table-cell">
                         {p.promotion_payments?.length > 0 ? (
                           <Badge className="bg-black text-white dark:bg-white dark:text-black border-black dark:border-white">Paid</Badge>
                         ) : (
                           <Badge variant="outline">No payment</Badge>
                         )}
                       </TableCell>
                       <TableCell>
                         <Badge className={
                           p.status === "active" ? "bg-black text-white dark:bg-white dark:text-black border-black dark:border-white" :
                             p.status === "paid" ? "bg-neutral-100 dark:bg-neutral-900 text-black dark:text-white border-neutral-300 dark:border-neutral-700" :
                               p.status === "pending" ? "bg-neutral-100 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800" :
                                 p.status === "rejected" ? "bg-destructive text-destructive-foreground border-destructive" :
                                   "bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800"
                         }>{p.status}</Badge>
                       </TableCell>
                       <TableCell className="hidden sm:table-cell text-sm">{new Date(p.created_at).toLocaleDateString()}</TableCell>
                       <TableCell>
                         <div className="flex flex-col xs:flex-row gap-1 xs:gap-2">
                           {p.status === "pending" && (
                             <>
                               <Button size="sm" onClick={() => updateStatus(p.id, "active")} className="h-7 xs:h-8 px-1.5 xs:px-2 text-[10px] xs:text-xs">
                                 <CheckCircle className="h-2.5 w-2.5 xs:h-3 xs:w-3 mr-0.5 xs:mr-1" /> Approve
                               </Button>
                               <Button size="sm" variant="outline" onClick={() => updateStatus(p.id, "rejected")} className="h-7 xs:h-8 px-1.5 xs:px-2 text-[10px] xs:text-xs">
                                 <XCircle className="h-2.5 w-2.5 xs:h-3 xs:w-3 mr-0.5 xs:mr-1" /> Reject
                               </Button>
                             </>
                           )}
                           {p.status === "active" && (
                             <Button size="sm" variant="outline" onClick={() => updateStatus(p.id, "expired")} className="h-7 xs:h-8 px-1.5 xs:px-2 text-[10px] xs:text-xs">
                               Mark Expired
                             </Button>
                           )}
                         </div>
                       </TableCell>
                     </TableRow>
                   ))}
                 </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </AdminWorkspaceLayout>
  );
};

export default AdminPromotions;
