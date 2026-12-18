import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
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
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { ExternalLink, Loader2, Save, Send, ShieldCheck } from "lucide-react";

type ClaimStatus =
  | "New"
  | "Instructions Sent"
  | "Awaiting Verification"
  | "Claimed"
  | "Rejected";

const CLAIM_STATUSES: ClaimStatus[] = [
  "New",
  "Instructions Sent",
  "Awaiting Verification",
  "Claimed",
  "Rejected",
];

interface Claim {
  id: string;
  platform: "Spotify" | "Boomplay";
  name: string;
  email: string;
  link: string | null;
  distributor: string | null;
  notes: string | null;
  country_code: string | null;
  mobile_number: string | null;
  email_verified: boolean | null;
  social_platform: string | null;
  social_profile_link: string | null;
  social_proof_file: string | null;
  label_proof_file: string | null;
  payment_status: string;
  payment_transaction_id: string | null;
  payment_amount: number | null;
  claim_status: ClaimStatus;
  admin_notes: string | null;
  created_at: string;
}

const statusBadgeClass: Record<ClaimStatus, string> = {
  New: "bg-neutral-100 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-800",
  "Instructions Sent": "bg-neutral-100 dark:bg-neutral-900 text-black dark:text-white border border-neutral-300 dark:border-neutral-700",
  "Awaiting Verification": "bg-neutral-100 dark:bg-neutral-900 text-black dark:text-white border border-neutral-300 dark:border-neutral-700",
  Claimed: "bg-black text-white dark:bg-white dark:text-black border border-black dark:border-white",
  Rejected: "bg-destructive text-destructive-foreground border border-destructive",
};

const AdminSpotifyClaims = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [user, setUser] = useState<any>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [statusInputs, setStatusInputs] = useState<Record<string, ClaimStatus>>({});
  const [notesInputs, setNotesInputs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [resending, setResending] = useState<string | null>(null);

  const tableFor = (platform: Claim["platform"]) =>
    platform === "Spotify" ? "spotify_claims" : "boomplay_claims";

  useEffect(() => {
    const init = async () => {
      const {
        data: { session },
      } = await neon.auth.getSession();
      if (!session) {
        navigate("/auth");
        return;
      }
      setUser(session.user);
      const { data: roles } = await neon
        .from("user_roles")
        .select("role")
        .eq("user_id", session.user.id);
      let admin = !!roles?.some((r: any) => r.role === "admin");
      if (!admin) {
        try {
          const statusRes = await callAuthenticatedGet<{ isAdmin?: boolean }>("/api/auth/admin-status");
          admin = Boolean(statusRes?.isAdmin);
        } catch {
          // Keep false if unreachable
        }
      }
      setIsAdmin(admin);
      if (admin) await loadClaims();
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  async function loadClaims() {
    const [spotifyRes, boomplayRes] = await Promise.all([
      (neon as any)
        .from("spotify_claims")
        .select(
          "id, name, email, spotify_link, distributor, notes, country_code, mobile_number, email_verified, social_platform, social_profile_link, social_proof_file, label_proof_file, payment_status, payment_transaction_id, payment_amount, claim_status, admin_notes, created_at"
        )
        .order("created_at", { ascending: false }),
      (neon as any)
        .from("boomplay_claims")
        .select(
          "id, name, email, boomplay_link, distributor, notes, country_code, mobile_number, email_verified, social_platform, social_profile_link, social_proof_file, label_proof_file, payment_status, payment_transaction_id, payment_amount, claim_status, admin_notes, created_at"
        )
        .order("created_at", { ascending: false }),
    ]);

    if (spotifyRes.error) {
      toast({
        title: "Failed to load claims",
        description: spotifyRes.error.message,
        variant: "destructive",
      });
      return;
    }
    if (boomplayRes.error) {
      toast({
        title: "Failed to load claims",
        description: boomplayRes.error.message,
        variant: "destructive",
      });
      return;
    }

    const spotifyRows = (spotifyRes.data || []).map((r: any) => ({
      ...r,
      platform: "Spotify" as const,
      link: r.spotify_link ?? null,
    }));
    const boomplayRows = (boomplayRes.data || []).map((r: any) => ({
      ...r,
      platform: "Boomplay" as const,
      link: r.boomplay_link ?? null,
    }));

    const rows = [...spotifyRows, ...boomplayRows] as Claim[];
    setClaims(rows);
    setStatusInputs(Object.fromEntries(rows.map((r) => [r.id, r.claim_status])));
    setNotesInputs(Object.fromEntries(rows.map((r) => [r.id, r.admin_notes || ""])));
  }

  async function saveClaim(c: Claim) {
    setSaving(c.id);
    try {
      const { error } = await (neon as any)
        .from(tableFor(c.platform))
        .update({
          claim_status: statusInputs[c.id],
          admin_notes: notesInputs[c.id] || null,
        })
        .eq("id", c.id);

      if (error) throw error;

      toast({ title: "Saved", description: `${c.name}'s claim updated.` });
      await loadClaims();
    } catch (err: any) {
      toast({
        title: "Save failed",
        description: err?.message ?? "Unknown error",
        variant: "destructive",
      });
    } finally {
      setSaving(null);
    }
  }

  async function resendInstructions(c: Claim) {
    setResending(c.id);
    try {
      await callAuthenticatedApi("/api/emails/claim-instructions", {
        platform: c.platform === "Spotify" ? "spotify" : "boomplay",
        claim_id: c.id,
        to_email: c.email,
        to_name: c.name,
        spotify_link: c.platform === "Spotify" ? c.link : null,
        boomplay_link: c.platform === "Boomplay" ? c.link : null,
      });

      if (statusInputs[c.id] !== "Instructions Sent") {
        await (neon as any)
          .from(tableFor(c.platform))
          .update({ claim_status: "Instructions Sent" })
          .eq("id", c.id);
      }

      toast({
        title: "Instructions resent",
        description: `Sent to ${c.email}.`,
      });
      await loadClaims();
    } catch (err: any) {
      toast({
        title: "Resend failed",
        description: err?.message ?? "Unknown error",
        variant: "destructive",
      });
    } finally {
      setResending(null);
    }
  }

  return (
    <AdminWorkspaceLayout
      activeRoute="spotify-claims"
      breadcrumb="Admin Console / Requests / Platform Claims"
      isLoading={isAdmin === null}
      isDenied={isAdmin === false}
    >
      <div className="space-y-6">
        <div className="flex items-start gap-3 pb-5 border-b border-neutral-200 dark:border-neutral-800">
          <div className="h-10 w-10 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center shrink-0 mt-0.5">
            <ShieldCheck className="h-5 w-5 text-black dark:text-white" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Platform Claims</h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
              Review Spotify and Boomplay claim submissions, update status, and resend verification instructions.
            </p>
          </div>
        </div>

        <div className="space-y-4">
          {claims.map((c) => (
            <Card key={c.id} className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                    <Badge
                      variant={c.platform === "Spotify" ? "default" : "outline"}
                    >
                      {c.platform}
                    </Badge>
                    {c.name}
                  </CardTitle>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="outline">
                      Payment: {c.payment_status}
                    </Badge>
                    <Badge className={statusBadgeClass[c.claim_status]}>
                      {c.claim_status}
                    </Badge>
                  </div>
                </div>
                <CardDescription className="text-xs sm:text-sm">
                  <span className="block sm:inline">{c.email}</span>
                  {c.distributor && (
                    <>
                      <span className="hidden sm:inline"> | </span>
                      <span className="block sm:inline">{c.distributor}</span>
                    </>
                  )}
                  {c.payment_amount != null && (
                    <>
                      <span className="hidden sm:inline"> | </span>
                      <span className="block sm:inline">K{c.payment_amount}</span>
                    </>
                  )}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-3">
                {c.link && (
                  <a
                    href={c.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sm text-black dark:text-white underline underline-offset-4 hover:opacity-80 break-all"
                  >
                    {c.link}
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                )}
                {c.notes && (
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    <span className="font-medium text-black dark:text-white">Artist notes:</span> {c.notes}
                  </p>
                )}
                {c.payment_transaction_id && (
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    <span className="font-medium text-black dark:text-white">Txn:</span>{" "}
                    {c.payment_transaction_id}
                  </p>
                )}

                {(c.country_code || c.mobile_number || c.social_platform || c.social_profile_link || c.social_proof_file || c.label_proof_file) && (
                  <div className="rounded-md bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-3 text-xs space-y-1">
                    <p className="font-medium mb-1">Identity proof</p>
                    {(c.country_code || c.mobile_number) && (
                      <p className="text-muted-foreground">
                        <span className="font-medium">Mobile:</span>{" "}
                        {[c.country_code, c.mobile_number].filter(Boolean).join(" ")}
                        {c.email_verified ? " | email verified" : ""}
                      </p>
                    )}
                    {!c.country_code && !c.mobile_number && c.email_verified && (
                      <p className="text-muted-foreground">
                        <span className="font-medium">Email:</span> verified
                      </p>
                    )}
                    {c.social_platform && (
                      <p className="text-muted-foreground">
                        <span className="font-medium">Social:</span> {c.social_platform}
                        {c.social_profile_link ? ` — ${c.social_profile_link}` : ""}
                        {c.social_proof_file ? ` (${c.social_proof_file})` : ""}
                      </p>
                    )}
                    {c.label_proof_file && (
                      <p className="text-muted-foreground">
                        <span className="font-medium">Label/Distributor proof:</span>{" "}
                        {c.label_proof_file}
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label className="text-sm">Claim status</Label>
                    <Select
                      value={statusInputs[c.id]}
                      onValueChange={(v) =>
                        setStatusInputs({ ...statusInputs, [c.id]: v as ClaimStatus })
                      }
                    >
                      <SelectTrigger className="bg-background w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-background z-50">
                        {CLAIM_STATUSES.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-end gap-2">
                    <Button
                      onClick={() => saveClaim(c)}
                      disabled={saving === c.id}
                      className="w-full sm:w-auto"
                    >
                      {saving === c.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <>
                          <Save className="h-4 w-4 mr-1" /> Save
                        </>
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => resendInstructions(c)}
                      disabled={resending === c.id || saving === c.id}
                      className="w-full sm:w-auto"
                    >
                      {resending === c.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <>
                          <Send className="h-4 w-4 mr-1" /> Resend
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-sm">Admin notes</Label>
                  <Textarea
                    value={notesInputs[c.id] || ""}
                    onChange={(e) =>
                      setNotesInputs({ ...notesInputs, [c.id]: e.target.value })
                    }
                    rows={2}
                    placeholder="Internal notes (visible to the artist on their status page)"
                  />
                </div>
              </CardContent>
            </Card>
          ))}

          {claims.length === 0 && (
            <div className="text-center py-12 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
              <p className="text-neutral-600 dark:text-neutral-400">No claims yet.</p>
            </div>
          )}
        </div>
      </div>
    </AdminWorkspaceLayout>
  );
};

export default AdminSpotifyClaims;
