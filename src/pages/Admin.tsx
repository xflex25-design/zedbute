import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import emailjs from "@emailjs/browser";
import { neon } from "@/integrations/neon/client";
import {
  callAuthenticatedApi,
  callAuthenticatedGet,
  downloadAdminMediaFile,
  handleCoverImageError,
} from "@/lib/r2Upload";
import { Navbar } from "@/components/Navbar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import {
  Loader2,
  ShieldAlert,
  CheckCircle2,
  Disc,
  Radio,
  Clock,
  Eye,
  Send,
  XCircle,
  Download,
  PencilLine,
  ChevronDown,
  ChevronUp,
  Search,
  RefreshCw,
  Music,
} from "lucide-react";

const EMAILJS = {
  publicKey: "y6dBkyYNeiQ5-ONrT",
  serviceId: "service_m5ipkn6",
  templateId: "template_h6m0hkf",
};

const COMPLETION_MESSAGE =
  "Your music has been successfully distributed to all major streaming platforms including Spotify, Apple Music, Boomplay, YouTube Music, Tidal, Deezer and Amazon Music. Share your links, tell your fans and let the streams roll in! Thank you for trusting ZedBute. — The ZedBute Team";

interface AdminTrack {
  id: string;
  track_number: number;
  title: string;
  audio_url: string | null;
  duration_seconds?: number | null;
}

interface AdminRelease {
  id: string;
  user_id: string;
  title: string;
  artist_name: string;
  producer_name?: string | null;
  legal_name?: string | null;
  language?: string[] | null;
  release_type?: string | null;
  genre?: string | null;
  release_date?: string | null;
  cover_art_url?: string | null;
  audio_url?: string | null;
  status: string;
  upload_progress: number | null;
  admin_comments?: string | null;
  completion_email_sent_at?: string | null;
  distributed_at?: string | null;
  created_at?: string | null;
  profile_email?: string | null;
  profile_name?: string | null;
  tracks?: AdminTrack[];
}

type AdminStatusTab = "pending" | "in_review" | "delivered" | "rejected" | "all";
type ReviewActionStatus = "pending" | "in_review" | "delivered" | "rejected";

interface EditableFields {
  title: string;
  artistName: string;
  producerName: string;
  legalName: string;
  genre: string;
  releaseDate: string;
  tracks: Array<{ id: string; title: string }>;
}

function normalizeTabCategory(status: string | null | undefined): AdminStatusTab {
  const s = (status || "pending").toLowerCase().trim();
  if (["in_review", "under_review", "approved"].includes(s)) return "in_review";
  if (["delivered", "distributed", "live"].includes(s)) return "delivered";
  if (["rejected", "failed", "taken_down"].includes(s)) return "rejected";
  if (["pending", "pending_submission", "processing", "queued"].includes(s)) return "pending";
  return "all";
}

function statusBadgeLabel(status: string | null | undefined): string {
  const s = (status || "pending").toLowerCase().trim();
  switch (s) {
    case "pending":
    case "pending_submission":
      return "Pending";
    case "in_review":
    case "under_review":
      return "In Review";
    case "approved":
      return "Approved";
    case "delivered":
    case "distributed":
    case "live":
      return "Delivered";
    case "rejected":
      return "Rejected";
    case "unpaid":
      return "Unpaid";
    default:
      return s.replace(/_/g, " ");
  }
}

function statusBadgeClasses(status: string | null | undefined): string {
  const cat = normalizeTabCategory(status);
  switch (cat) {
    case "delivered":
      return "bg-foreground text-background border-foreground";
    case "in_review":
      return "bg-secondary text-secondary-foreground border-foreground/30";
    case "rejected":
      return "bg-destructive text-destructive-foreground border-destructive";
    default:
      return "bg-muted text-foreground border-border";
  }
}

const Admin = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [releases, setReleases] = useState<AdminRelease[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminStatusTab>("pending");
  const [searchQuery, setSearchQuery] = useState("");
  const [commentsById, setCommentsById] = useState<Record<string, string>>({});
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForms, setEditForms] = useState<Record<string, EditableFields>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  useEffect(() => {
    emailjs.init({ publicKey: EMAILJS.publicKey });
  }, []);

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
      let admin = !!roles?.some((r) => r.role === "admin");
      if (!admin) {
        try {
          const statusRes = await callAuthenticatedGet<{ isAdmin?: boolean }>("/api/auth/admin-status");
          admin = Boolean(statusRes?.isAdmin);
        } catch {
          // Keep false if unreachable
        }
      }
      setIsAdmin(admin);
      if (admin) await loadReleases();
    };
    init();
  }, [navigate]);

  const hydrateReleaseState = (merged: AdminRelease[]) => {
    const submittedOnly = merged.filter(
      (r) => (r.status || "").toLowerCase().trim() !== "unpaid"
    );
    setReleases(submittedOnly);
    setCommentsById((prev) => {
      const next = { ...prev };
      for (const r of submittedOnly) {
        if (next[r.id] === undefined) {
          next[r.id] = r.admin_comments || "";
        }
      }
      return next;
    });
  };

  const loadReleases = async () => {
    setLoadingList(true);
    try {
      const res = await callAuthenticatedGet<{ releases?: AdminRelease[] }>("/api/admin/releases");
      if (Array.isArray(res?.releases)) {
        hydrateReleaseState(res.releases);
        return;
      }
    } catch {
      // Fallback to direct Neon query if API route is unavailable
    } finally {
      setLoadingList(false);
    }

    try {
      const { data: rels } = await neon
        .from("music_releases")
        .select("*")
        .order("created_at", { ascending: false });
      if (!rels) return;
      const userIds = [...new Set(rels.map((r) => r.user_id))];
      const { data: profs } = await neon
        .from("profiles")
        .select("id,email,full_name,artist_name")
        .in("id", userIds);
      const profMap = new Map((profs || []).map((p) => [p.id, p]));
      const merged: AdminRelease[] = rels.map((r: any) => ({
        ...r,
        profile_email: profMap.get(r.user_id)?.email,
        profile_name: profMap.get(r.user_id)?.artist_name || profMap.get(r.user_id)?.full_name,
        tracks: [],
      }));
      hydrateReleaseState(merged);
    } catch (err: any) {
      toast({
        title: "Failed to load releases",
        description: err?.message || "Could not load release list.",
        variant: "destructive",
      });
    }
  };

  const startEditing = (release: AdminRelease) => {
    setExpandedIds((prev) => ({ ...prev, [release.id]: true }));
    setEditingId(release.id);
    setEditForms((prev) => ({
      ...prev,
      [release.id]: {
        title: release.title || "",
        artistName: release.artist_name || "",
        producerName: release.producer_name || "",
        legalName: release.legal_name || "",
        genre: release.genre || "",
        releaseDate: release.release_date ? String(release.release_date).slice(0, 10) : "",
        tracks: (release.tracks || []).map((t) => ({ id: t.id, title: t.title })),
      },
    }));
  };

  const handleDownload = async (urlOrKey: string, label: string, keyTag: string) => {
    setDownloadingKey(keyTag);
    try {
      await downloadAdminMediaFile(urlOrKey, label);
    } catch (err: any) {
      toast({
        title: "Download failed",
        description: err?.message || "Could not download file from storage.",
        variant: "destructive",
      });
    } finally {
      setDownloadingKey(null);
    }
  };

  const submitReviewAction = async (
    release: AdminRelease,
    nextStatus?: ReviewActionStatus
  ) => {
    const commentText = (commentsById[release.id] ?? "").trim();
    if (nextStatus === "rejected" && !commentText) {
      toast({
        title: "Comment required",
        description: "Please add a comment explaining why this release is rejected so the artist knows what to fix.",
        variant: "destructive",
      });
      return;
    }

    const actionKey = `${release.id}:${nextStatus || "save_metadata"}`;
    setSavingKey(actionKey);

    const edited = editingId === release.id ? editForms[release.id] : undefined;

    try {
      const payload: Record<string, unknown> = {
        releaseId: release.id,
        comments: commentText,
      };
      if (nextStatus) {
        payload.status = nextStatus;
      }
      if (edited) {
        payload.title = edited.title;
        payload.artistName = edited.artistName;
        payload.producerName = edited.producerName;
        payload.legalName = edited.legalName;
        payload.genre = edited.genre;
        payload.releaseDate = edited.releaseDate;
        payload.tracks = edited.tracks;
      }

      let serverResult: { release?: { completion_email_sent_at?: string | null } } | null = null;
      try {
        serverResult = await callAuthenticatedApi<{
          success: boolean;
          release?: { completion_email_sent_at?: string | null };
        }>("/api/admin/releases/review", payload);
      } catch (apiErr: any) {
        const status = Number(apiErr?.status || 0);
        const msg = String(apiErr?.message || "");
        const isRouteUnavailable =
          status === 0 ||
          status === 503 ||
          (status === 404 && msg.toLowerCase().includes("api route not found"));
        if (!isRouteUnavailable) {
          throw apiErr;
        }
        const fallbackUpdates: Record<string, any> = {
          admin_comments: commentText || null,
          updated_at: new Date().toISOString(),
        };
        if (nextStatus) {
          fallbackUpdates.status = nextStatus;
          fallbackUpdates.upload_progress =
            nextStatus === "delivered" ? 100 : nextStatus === "in_review" ? 50 : 0;
        }
        if (edited) {
          fallbackUpdates.title = edited.title;
          fallbackUpdates.artist_name = edited.artistName;
          fallbackUpdates.producer_name = edited.producerName || null;
          fallbackUpdates.legal_name = edited.legalName || null;
          fallbackUpdates.genre = edited.genre || null;
          fallbackUpdates.release_date = edited.releaseDate || null;
        }
        const { error: dbErr } = await neon
          .from("music_releases")
          .update(fallbackUpdates)
          .eq("id", release.id);
        if (dbErr) throw dbErr;
      }

      if (nextStatus === "delivered" && !release.completion_email_sent_at && !serverResult?.release?.completion_email_sent_at) {
        if (release.profile_email) {
          try {
            const extraNote = commentText ? `\n\nNotes from ZedBute:\n${commentText}` : "";
            await emailjs.send(EMAILJS.serviceId, EMAILJS.templateId, {
              to_email: release.profile_email,
              to_name: release.profile_name || release.artist_name,
              title: `Your release "${edited?.title || release.title}" is now delivered!`,
              message: `${COMPLETION_MESSAGE}${extraNote}`,
            });
            await neon
              .from("music_releases")
              .update({ completion_email_sent_at: new Date().toISOString() })
              .eq("id", release.id);
            setBanner(`Delivery email sent to ${release.profile_email}`);
            setTimeout(() => setBanner(null), 5000);
          } catch (emailErr: any) {
            toast({
              title: "Email failed",
              description: emailErr?.text || emailErr?.message || "EmailJS error",
              variant: "destructive",
            });
          }
        }
      } else if (nextStatus === "rejected" && release.profile_email) {
        try {
          await emailjs.send(EMAILJS.serviceId, EMAILJS.templateId, {
            to_email: release.profile_email,
            to_name: release.profile_name || release.artist_name,
            title: `Action Required: "${edited?.title || release.title}" Needs Updates`,
            message: `Hi ${release.profile_name || release.artist_name},\n\nYour release "${edited?.title || release.title}" needs attention before distribution:\n\n${commentText}\n\nPlease log into your ZedBute dashboard to review and update your submission.\n\n— The ZedBute Team`,
          });
        } catch {
          // Non-fatal if EmailJS fails
        }
      }

      if (editingId === release.id) {
        setEditingId(null);
      }

      toast({
        title: nextStatus
          ? `Marked as ${statusBadgeLabel(nextStatus)}`
          : "Details & comments saved",
        description: commentText
          ? "Saved with your admin comment and updated for the artist."
          : "Release updated successfully.",
      });

      await loadReleases();
    } catch (err: any) {
      toast({
        title: "Update failed",
        description: err?.message || "Could not update release.",
        variant: "destructive",
      });
    } finally {
      setSavingKey(null);
    }
  };

  const tabCounts = useMemo(() => {
    const counts: Record<AdminStatusTab, number> = {
      pending: 0,
      in_review: 0,
      delivered: 0,
      rejected: 0,
      all: releases.length,
    };
    for (const r of releases) {
      const cat = normalizeTabCategory(r.status);
      if (cat !== "all") {
        counts[cat] += 1;
      }
    }
    return counts;
  }, [releases]);

  const filteredReleases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return releases.filter((r) => {
      if (activeTab !== "all" && normalizeTabCategory(r.status) !== activeTab) {
        return false;
      }
      if (!q) return true;
      return (
        (r.title || "").toLowerCase().includes(q) ||
        (r.artist_name || "").toLowerCase().includes(q) ||
        (r.profile_email || "").toLowerCase().includes(q)
      );
    });
  }, [releases, activeTab, searchQuery]);

  if (isAdmin === null) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="pt-24 text-center">
          <Loader2 className="h-6 w-6 animate-spin mx-auto" />
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-gradient-hero">
        <Navbar />
        <div className="container mx-auto pt-24 max-w-md">
          <Card>
            <CardContent className="pt-6 text-center space-y-3">
              <ShieldAlert className="h-12 w-12 mx-auto text-destructive" />
              <h2 className="text-xl font-bold">Admins only</h2>
              <p className="text-sm text-muted-foreground">You don't have access to this page.</p>
              <Button onClick={() => navigate("/dashboard")}>Back</Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const tabs: Array<{ key: AdminStatusTab; label: string; count: number }> = [
    { key: "pending", label: "Pending", count: tabCounts.pending },
    { key: "in_review", label: "In Review", count: tabCounts.in_review },
    { key: "delivered", label: "Delivered", count: tabCounts.delivered },
    { key: "rejected", label: "Rejected", count: tabCounts.rejected },
    { key: "all", label: "All", count: tabCounts.all },
  ];

  return (
    <div className="min-h-screen bg-gradient-hero">
      <Navbar />
      <div className="container mx-auto px-4 pt-20 sm:pt-24 pb-12 max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="text-3xl font-bold">Admin — Releases</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Review paid submissions, fix metadata, download assets, and set status with artist comments.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={loadReleases}
              disabled={loadingList}
              className="gap-1.5"
            >
              <RefreshCw className={`h-4 w-4 ${loadingList ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button variant="default" size="sm" onClick={() => navigate("/admin/distribution-engine")} className="gap-1.5">
              <Radio className="h-4 w-4" /> Distribution Engine
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/admin/payouts")}>
              Manage Payouts
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/admin/premium")}>
              Premium Subs
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/admin/spotify-claims")}>
              Spotify Claims
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/admin/playlist-submissions")}>
              Playlist Submissions
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/admin/playlists")}>
              Manage Playlists
            </Button>
          </div>
        </div>

        {banner && (
          <div className="mb-4 p-4 bg-muted/50 border border-foreground/30 text-foreground rounded-lg flex items-center gap-2 animate-fade-in">
            <CheckCircle2 className="h-5 w-5 shrink-0" /> <span>{banner}</span>
          </div>
        )}

        {/* Filter Tabs & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Release status filters">
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.key)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold border transition-colors ${
                    active
                      ? "bg-foreground text-background border-foreground"
                      : "bg-card text-foreground border-border hover:bg-muted"
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Search title, artist, email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9"
            />
          </div>
        </div>

        <div className="space-y-4">
          {filteredReleases.map((r) => {
            const isExpanded = !!expandedIds[r.id];
            const isEditing = editingId === r.id;
            const editState = editForms[r.id];
            const currentComment = commentsById[r.id] ?? "";
            const isSavingThis = savingKey?.startsWith(`${r.id}:`) ?? false;

            const trackList: Array<{ id?: string; track_number: number; title: string; audio_url: string | null }> =
              r.tracks && r.tracks.length > 0
                ? r.tracks
                : r.audio_url
                  ? [{ track_number: 1, title: r.title, audio_url: r.audio_url }]
                  : [];

            return (
              <Card key={r.id} className="shadow-card">
                <CardHeader className="pb-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {r.cover_art_url ? (
                        <img
                          src={r.cover_art_url}
                          alt={r.title}
                          onError={(e) => handleCoverImageError(e)}
                          className="w-16 h-16 rounded-lg object-cover border border-border shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-lg bg-muted flex items-center justify-center shrink-0">
                          <Music className="h-6 w-6 text-muted-foreground" />
                        </div>
                      )}
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <CardTitle className="text-base sm:text-lg">{r.title}</CardTitle>
                          <Badge variant="outline" className="uppercase text-[10px]">
                            {r.release_type || "single"}
                          </Badge>
                          <Badge className={`border text-xs ${statusBadgeClasses(r.status)}`}>
                            {statusBadgeLabel(r.status)}
                          </Badge>
                        </div>
                        <CardDescription className="text-xs sm:text-sm space-y-0.5">
                          <span className="block">
                            Artist: <strong className="text-foreground">{r.artist_name}</strong>
                            {r.profile_email ? ` (${r.profile_email})` : ""}
                          </span>
                          <span className="block">
                            Genre: {r.genre || "—"} &bull; Release Date: {r.release_date ? String(r.release_date).slice(0, 10) : "—"}
                            {r.created_at
                              ? ` • Submitted ${new Date(r.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`
                              : ""}
                          </span>
                        </CardDescription>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      {r.cover_art_url && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={downloadingKey === `${r.id}:cover`}
                          onClick={() =>
                            handleDownload(
                              r.cover_art_url!,
                              `${r.title.replace(/[^a-zA-Z0-9_-]+/g, "_")}_cover.jpg`,
                              `${r.id}:cover`
                            )
                          }
                        >
                          {downloadingKey === `${r.id}:cover` ? (
                            <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5 mr-1.5" />
                          )}
                          Cover
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          isEditing ? setEditingId(null) : startEditing(r)
                        }
                      >
                        <PencilLine className="h-3.5 w-3.5 mr-1.5" />
                        {isEditing ? "Cancel Edit" : "Edit Details"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setExpandedIds((prev) => ({ ...prev, [r.id]: !isExpanded }))
                        }
                      >
                        {isExpanded ? (
                          <>
                            Hide Details <ChevronUp className="h-4 w-4 ml-1" />
                          </>
                        ) : (
                          <>
                            Files & Details <ChevronDown className="h-4 w-4 ml-1" />
                          </>
                        )}
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  {/* Expandable Metadata, Editing & Audio Track Downloads */}
                  {(isExpanded || isEditing) && (
                    <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-4">
                      {isEditing && editState ? (
                        <div className="space-y-3">
                          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                            Correct Release Details
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <Label className="text-xs">Release Title</Label>
                              <Input
                                value={editState.title}
                                onChange={(e) =>
                                  setEditForms((prev) => ({
                                    ...prev,
                                    [r.id]: { ...editState, title: e.target.value },
                                  }))
                                }
                              />
                            </div>
                            <div>
                              <Label className="text-xs">Artist Name</Label>
                              <Input
                                value={editState.artistName}
                                onChange={(e) =>
                                  setEditForms((prev) => ({
                                    ...prev,
                                    [r.id]: { ...editState, artistName: e.target.value },
                                  }))
                                }
                              />
                            </div>
                            <div>
                              <Label className="text-xs">Producer Name</Label>
                              <Input
                                value={editState.producerName}
                                onChange={(e) =>
                                  setEditForms((prev) => ({
                                    ...prev,
                                    [r.id]: { ...editState, producerName: e.target.value },
                                  }))
                                }
                              />
                            </div>
                            <div>
                              <Label className="text-xs">Legal / Songwriter Name</Label>
                              <Input
                                value={editState.legalName}
                                onChange={(e) =>
                                  setEditForms((prev) => ({
                                    ...prev,
                                    [r.id]: { ...editState, legalName: e.target.value },
                                  }))
                                }
                              />
                            </div>
                            <div>
                              <Label className="text-xs">Genre</Label>
                              <Input
                                value={editState.genre}
                                onChange={(e) =>
                                  setEditForms((prev) => ({
                                    ...prev,
                                    [r.id]: { ...editState, genre: e.target.value },
                                  }))
                                }
                              />
                            </div>
                            <div>
                              <Label className="text-xs">Release Date</Label>
                              <Input
                                type="date"
                                value={editState.releaseDate}
                                onChange={(e) =>
                                  setEditForms((prev) => ({
                                    ...prev,
                                    [r.id]: { ...editState, releaseDate: e.target.value },
                                  }))
                                }
                              />
                            </div>
                          </div>

                          {editState.tracks.length > 0 && (
                            <div className="space-y-2 pt-2">
                              <Label className="text-xs">Track Titles</Label>
                              {editState.tracks.map((tr, idx) => (
                                <div key={tr.id} className="flex items-center gap-2">
                                  <span className="text-xs font-mono text-muted-foreground w-6">
                                    #{idx + 1}
                                  </span>
                                  <Input
                                    value={tr.title}
                                    onChange={(e) => {
                                      const nextTracks = editState.tracks.map((item) =>
                                        item.id === tr.id ? { ...item, title: e.target.value } : item
                                      );
                                      setEditForms((prev) => ({
                                        ...prev,
                                        [r.id]: { ...editState, tracks: nextTracks },
                                      }));
                                    }}
                                  />
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="flex justify-end">
                            <Button
                              type="button"
                              size="sm"
                              disabled={isSavingThis}
                              onClick={() => submitReviewAction(r)}
                            >
                              {savingKey === `${r.id}:save_metadata` && (
                                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                              )}
                              Save Details
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                          <div>
                            <span className="text-muted-foreground block">Producer</span>
                            <span className="font-medium">{r.producer_name || "—"}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block">Legal / Rights Name</span>
                            <span className="font-medium">{r.legal_name || "—"}</span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block">Language(s)</span>
                            <span className="font-medium">
                              {Array.isArray(r.language) && r.language.length > 0
                                ? r.language.join(", ")
                                : "English"}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block">Account Name</span>
                            <span className="font-medium">{r.profile_name || "—"}</span>
                          </div>
                        </div>
                      )}

                      {/* Audio Track Downloads */}
                      <div className="space-y-2 pt-2 border-t border-border/60">
                        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Audio Tracks ({trackList.length})
                        </p>
                        {trackList.length === 0 ? (
                          <p className="text-xs text-muted-foreground">No audio files attached.</p>
                        ) : (
                          <div className="space-y-2">
                            {trackList.map((tr) => (
                              <div
                                key={tr.id || tr.track_number}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-mono text-muted-foreground">
                                    {tr.track_number}.
                                  </span>
                                  <span className="font-medium truncate">{tr.title}</span>
                                </div>
                                {tr.audio_url ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={downloadingKey === `${r.id}:tr:${tr.track_number}`}
                                    onClick={() =>
                                      handleDownload(
                                        tr.audio_url!,
                                        `${tr.track_number}_${tr.title.replace(/[^a-zA-Z0-9_-]+/g, "_")}`,
                                        `${r.id}:tr:${tr.track_number}`
                                      )
                                    }
                                    className="h-7 text-xs shrink-0"
                                  >
                                    {downloadingKey === `${r.id}:tr:${tr.track_number}` ? (
                                      <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                                    ) : (
                                      <Download className="h-3 w-3 mr-1" />
                                    )}
                                    Download Audio
                                  </Button>
                                ) : (
                                  <span className="text-muted-foreground">No file URL</span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Admin Comments + Action Buttons */}
                  <div className="space-y-2">
                    <Label htmlFor={`comments-${r.id}`} className="text-xs font-semibold">
                      Admin Comments / Feedback (visible to the artist)
                    </Label>
                    <Textarea
                      id={`comments-${r.id}`}
                      rows={2}
                      placeholder="Add notes about manual edits, delivery status, or what the artist must fix if rejected..."
                      value={currentComment}
                      onChange={(e) =>
                        setCommentsById((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isSavingThis}
                        onClick={() => submitReviewAction(r, "in_review")}
                        className="gap-1.5"
                      >
                        {savingKey === `${r.id}:in_review` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                        In Review
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        disabled={isSavingThis}
                        onClick={() => submitReviewAction(r, "delivered")}
                        className="gap-1.5"
                      >
                        {savingKey === `${r.id}:delivered` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        Delivered
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={isSavingThis}
                        onClick={() => submitReviewAction(r, "rejected")}
                        className="gap-1.5"
                      >
                        {savingKey === `${r.id}:rejected` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        Rejected
                      </Button>

                      {normalizeTabCategory(r.status) !== "pending" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isSavingThis}
                          onClick={() => submitReviewAction(r, "pending")}
                          className="gap-1.5 text-muted-foreground"
                        >
                          <Clock className="h-3.5 w-3.5" />
                          Move to Pending
                        </Button>
                      )}
                    </div>

                    {r.completion_email_sent_at && (
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5 text-foreground" /> Delivery email sent
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}

          {filteredReleases.length === 0 && (
            <div className="text-center py-12 bg-card rounded-xl border border-border">
              <Disc className="mx-auto h-12 w-12 text-muted-foreground mb-3" />
              <p className="text-muted-foreground">
                No releases in{" "}
                <span className="font-semibold text-foreground">
                  {tabs.find((t) => t.key === activeTab)?.label || activeTab}
                </span>
                .
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Admin;
