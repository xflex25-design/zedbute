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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { ExternalLink, Loader2, CheckCircle2, XCircle, PencilLine, ClipboardList } from "lucide-react";

type ReviewStatus =
  | "pending_review"
  | "approved"
  | "rejected"
  | "changes_requested";

interface Submission {
  id: string;
  artist_id: string;
  playlist_id: string;
  song_title: string;
  artist_name: string;
  release_link: string;
  curator_message: string | null;
  payment_status: string;
  review_status: ReviewStatus;
  admin_notes: string | null;
  created_at: string;
  playlist_name?: string;
  artist_email?: string;
}

const reviewBadge: Record<ReviewStatus, string> = {
  pending_review: "bg-neutral-100 dark:bg-neutral-900 text-black dark:text-white border border-neutral-300 dark:border-neutral-700",
  approved: "bg-black text-white dark:bg-white dark:text-black border border-black dark:border-white",
  rejected: "bg-destructive text-destructive-foreground border border-destructive",
  changes_requested: "bg-neutral-100 dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border border-neutral-300 dark:border-neutral-700",
};

const AdminPlaylistSubmissions = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [subs, setSubs] = useState<Submission[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [acting, setActing] = useState<string | null>(null);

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
      if (admin) await loadSubs();
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  async function loadSubs() {
    const { data: rows } = await (neon as any)
      .from("playlist_submissions")
      .select(
        "id, artist_id, playlist_id, song_title, artist_name, release_link, curator_message, payment_status, review_status, admin_notes, created_at"
      )
      .eq("payment_status", "paid")
      .order("created_at", { ascending: false });

    const list = (rows || []) as Submission[];
    if (list.length === 0) {
      setSubs(list);
      return;
    }

    const playlistIds = [...new Set(list.map((s) => s.playlist_id))];
    const artistIds = [...new Set(list.map((s) => s.artist_id))];

    const [{ data: playlists }, { data: profiles }] = await Promise.all([
      (neon as any)
        .from("playlists")
        .select("id, name")
        .in("id", playlistIds),
      neon
        .from("profiles")
        .select("id, email, artist_name")
        .in("id", artistIds),
    ]);

    const pMap = new Map((playlists || []).map((p: any) => [p.id, p.name]));
    const aMap = new Map(
      (profiles || []).map((p: any) => [p.id, p.email])
    );

      setSubs(
        list.map((s) => ({
          ...s,
          playlist_name: (pMap.get(s.playlist_id) as string) || "Unknown",
          artist_email: (aMap.get(s.artist_id) as string) || "",
        }))
      );
    setNotes(Object.fromEntries(list.map((s) => [s.id, s.admin_notes || ""])));
  }

  async function review(id: string, status: ReviewStatus) {
    const note = (notes[id] || "").trim();
    if (status === "changes_requested" && !note) {
      toast({
        title: "Add a note",
        description: "Explain what the artist should change.",
        variant: "destructive",
      });
      return;
    }

    setActing(id);
    try {
      const { error } = await (neon as any)
        .from("playlist_submissions")
        .update({ review_status: status, admin_notes: note || null })
        .eq("id", id);

      if (error) throw error;

      let notifyFailed = false;
      try {
        await callAuthenticatedApi("/api/emails/playlist-status", {
          submissionId: id,
          status,
          notes: note,
        });
      } catch {
        notifyFailed = true;
      }

      if (notifyFailed) {
        toast({
          title: "Status updated",
          description: "But the artist notification failed to send.",
          variant: "destructive",
        });
      } else {
        toast({ title: "Updated", description: `Marked as ${status.replace("_", " ")}.` });
      }
      await loadSubs();
    } catch (err: any) {
      toast({
        title: "Update failed",
        description: err?.message ?? "Unknown error",
        variant: "destructive",
      });
    } finally {
      setActing(null);
    }
  }

  return (
    <AdminWorkspaceLayout
      activeRoute="playlist-submissions"
      breadcrumb="Admin Console / Requests / Playlist Submissions"
      isLoading={isAdmin === null}
      isDenied={isAdmin === false}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center shrink-0 mt-0.5">
              <ClipboardList className="h-5 w-5 text-black dark:text-white" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Playlist Submissions</h1>
              <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
                Review paid playlist pitches, add curator feedback, and approve or reject tracks.
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="rounded-md border-neutral-300 dark:border-neutral-700"
            onClick={() => navigate("/admin/playlists")}
          >
            Manage Playlists
          </Button>
        </div>

        <div className="space-y-4">
          {subs.map((s) => (
            <Card key={s.id} className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base sm:text-lg">
                    {s.song_title}{" "}
                    <span className="text-muted-foreground font-normal">
                      by {s.artist_name}
                    </span>
                  </CardTitle>
                  <Badge className={reviewBadge[s.review_status]}>
                    {s.review_status.replace("_", " ")}
                  </Badge>
                </div>
                <CardDescription className="text-xs sm:text-sm">
                  <span className="block sm:inline">{s.playlist_name}</span>
                  <span className="hidden sm:inline"> | </span>
                  <span className="block sm:inline">{s.artist_email || "no email"}</span>
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-3">
                <a
                  href={s.release_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-sm text-black dark:text-white underline underline-offset-4 hover:opacity-80 break-all"
                >
                  {s.release_link}
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>

                {s.curator_message && (
                  <p className="text-xs text-muted-foreground">
                    <span className="font-medium">Artist message:</span>{" "}
                    {s.curator_message}
                  </p>
                )}

                <div className="space-y-2">
                  <Label className="text-sm">Admin note (optional)</Label>
                  <Input
                    value={notes[s.id] || ""}
                    onChange={(e) =>
                      setNotes({ ...notes, [s.id]: e.target.value })
                    }
                    placeholder="Add a note for the artist (required for changes requested)"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    onClick={() => review(s.id, "approved")}
                    disabled={acting === s.id}
                  >
                    {acting === s.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4 mr-1" /> Approve
                      </>
                    )}
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() => review(s.id, "rejected")}
                    disabled={acting === s.id}
                  >
                    <XCircle className="h-4 w-4 mr-1" /> Reject
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => review(s.id, "changes_requested")}
                    disabled={acting === s.id}
                  >
                    <PencilLine className="h-4 w-4 mr-1" /> Request Changes
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}

          {subs.length === 0 && (
            <div className="text-center py-12 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
              <CheckCircle2 className="mx-auto h-12 w-12 text-neutral-400 mb-3" />
              <p className="text-neutral-600 dark:text-neutral-400">No paid submissions awaiting review.</p>
            </div>
          )}
        </div>
      </div>
    </AdminWorkspaceLayout>
  );
};

export default AdminPlaylistSubmissions;
