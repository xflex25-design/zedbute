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
import { AdminWorkspaceLayout } from "@/components/AdminWorkspaceLayout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  Loader2,
  CheckCircle2,
  Disc,
  Radio,
  Clock,
  Eye,
  Send,
  XCircle,
  Download,
  PencilLine,
  Search,
  RefreshCw,
  Music,
  SlidersHorizontal,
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

type AdminStatusTab = "all" | "pending" | "in_review" | "delivered" | "rejected";
type ReviewActionStatus = "pending" | "in_review" | "delivered" | "rejected";
type SortOption = "newest" | "oldest" | "title";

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
      return "bg-white/95 dark:bg-neutral-950/90 text-red-600 dark:text-red-400 border-neutral-200 dark:border-neutral-800";
    case "in_review":
      return "bg-white/95 dark:bg-neutral-950/90 text-blue-600 dark:text-blue-400 border-neutral-200 dark:border-neutral-800";
    case "rejected":
      return "bg-white/95 dark:bg-neutral-950/90 text-red-600 dark:text-red-400 border-neutral-200 dark:border-neutral-800";
    default:
      return "bg-white/95 dark:bg-neutral-950/90 text-neutral-900 dark:text-neutral-100 border-neutral-200 dark:border-neutral-800";
  }
}

const Admin = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [releases, setReleases] = useState<AdminRelease[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminStatusTab>("pending");
  const [sortBy, setSortBy] = useState<SortOption>("newest");
  const [searchQuery, setSearchQuery] = useState("");
  const [commentsById, setCommentsById] = useState<Record<string, string>>({});
  const [selectedReleaseId, setSelectedReleaseId] = useState<string | null>(null);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const openReviewDialog = (release: AdminRelease, editImmediately = false) => {
    setSelectedReleaseId(release.id);
    if (editImmediately) {
      startEditing(release);
    } else {
      setEditingId(null);
    }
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

      if (nextStatus) {
        setSelectedReleaseId(null);
      }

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
      all: releases.length,
      pending: 0,
      in_review: 0,
      delivered: 0,
      rejected: 0,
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
    const filtered = releases.filter((r) => {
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

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortBy === "title") {
        return (a.title || "").localeCompare(b.title || "");
      }
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return sortBy === "oldest" ? timeA - timeB : timeB - timeA;
    });
    return sorted;
  }, [releases, activeTab, searchQuery, sortBy]);

  const selectedRelease = useMemo(
    () => releases.find((r) => r.id === selectedReleaseId) || null,
    [releases, selectedReleaseId]
  );

  const tabs: Array<{ key: AdminStatusTab; label: string; count: number }> = [
    { key: "pending", label: "Pending", count: tabCounts.pending },
    { key: "in_review", label: "In Review", count: tabCounts.in_review },
    { key: "delivered", label: "Delivered", count: tabCounts.delivered },
    { key: "rejected", label: "Rejected", count: tabCounts.rejected },
    { key: "all", label: "All", count: tabCounts.all },
  ];

  const getTrackList = (r: AdminRelease) =>
    r.tracks && r.tracks.length > 0
      ? r.tracks
      : r.audio_url
        ? [{ track_number: 1, title: r.title, audio_url: r.audio_url }]
        : [];

  return (
    <AdminWorkspaceLayout
      activeRoute="submissions"
      breadcrumb="Admin Console / Submissions"
      pendingCount={tabCounts.pending}
      isLoading={isAdmin === null}
      isDenied={isAdmin === false}
    >
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center shrink-0 mt-0.5">
              <Disc className="h-5 w-5 text-black dark:text-white" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                All Submissions
              </h1>
              <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
                Review paid releases, inspect metadata and audio files, and manage delivery status.
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate("/admin/distribution-engine")}
            className="gap-2 rounded-md border-neutral-300 dark:border-neutral-700 whitespace-nowrap shrink-0"
          >
            <Radio className="h-4 w-4" />
            Distribution Engine
          </Button>
        </div>

        {banner && (
          <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-black dark:text-white rounded-md flex items-center gap-2 text-sm">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{banner}</span>
          </div>
        )}

        {/* Filter & Control Toolbar */}
        <div className="space-y-3">
          <div
            className="flex flex-wrap items-center gap-2"
            role="tablist"
            aria-label="Release status filters"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.key)}
                  className={`px-3.5 py-2 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    active
                      ? "bg-black text-white dark:bg-white dark:text-black border-black dark:border-white"
                      : "bg-white dark:bg-neutral-950 text-black dark:text-white border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-900"
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="h-4 w-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                placeholder="Search title, artist, email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 h-9 rounded-md border-neutral-300 dark:border-neutral-700"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs text-neutral-500 dark:text-neutral-400 whitespace-nowrap flex items-center gap-1">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Sort By:
                </span>
                <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortOption)}>
                  <SelectTrigger className="h-9 w-40 rounded-md border-neutral-300 dark:border-neutral-700 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="rounded-md border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
                    <SelectItem value="newest">Newest first</SelectItem>
                    <SelectItem value="oldest">Oldest first</SelectItem>
                    <SelectItem value="title">Title (A–Z)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={loadReleases}
                disabled={loadingList}
                className="h-9 gap-1.5 rounded-md border-neutral-300 dark:border-neutral-700 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`} />
                Reload
              </Button>
            </div>
          </div>
        </div>

        {/* Loading Skeletons */}
        {loadingList && releases.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3, 4, 5, 6].map((idx) => (
              <div
                key={idx}
                className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 overflow-hidden"
              >
                <div className="aspect-square bg-neutral-100 dark:bg-neutral-900 animate-pulse" />
                <div className="p-4 space-y-2.5">
                  <div className="h-4 w-3/4 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse" />
                  <div className="h-3.5 w-1/2 bg-neutral-100 dark:bg-neutral-900 rounded animate-pulse" />
                  <div className="h-8 w-full bg-neutral-100 dark:bg-neutral-900 rounded animate-pulse mt-3" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredReleases.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredReleases.map((r) => {
              const trackList = getTrackList(r);
              const submittedLabel = r.created_at
                ? new Date(r.created_at).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })
                : "—";

              return (
                <article
                  key={r.id}
                  className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 overflow-hidden flex flex-col transition-colors hover:border-black dark:hover:border-white"
                >
                  {/* Visual Square Cover Header */}
                  <button
                    type="button"
                    onClick={() => openReviewDialog(r)}
                    className="relative aspect-square w-full bg-neutral-100 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 overflow-hidden block text-left group"
                    aria-label={`Inspect ${r.title}`}
                  >
                    <span
                      className={`absolute top-2.5 right-2.5 z-10 inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-semibold backdrop-blur-sm shadow-sm ${statusBadgeClasses(r.status)}`}
                    >
                      {statusBadgeLabel(r.status)}
                    </span>
                    {r.cover_art_url ? (
                      <img
                        src={r.cover_art_url}
                        alt={r.title}
                        onError={(e) => handleCoverImageError(e)}
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-neutral-400">
                        <Music className="h-10 w-10" />
                        <span className="text-xs">No cover art</span>
                      </div>
                    )}
                  </button>

                  {/* Card Details */}
                  <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-2">
                      <div>
                        <h2 className="text-base font-bold tracking-tight text-black dark:text-white leading-snug line-clamp-1">
                          {r.title}
                        </h2>
                        <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300 truncate mt-0.5">
                          {r.artist_name}
                        </p>
                        {r.profile_email && (
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                            {r.profile_email}
                          </p>
                        )}
                      </div>

                      <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                        {r.genre || "Uncategorized"} · {submittedLabel} · {trackList.length}{" "}
                        {trackList.length === 1 ? "track" : "tracks"}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <Badge
                          variant="outline"
                          className="capitalize text-[11px] rounded-md border-neutral-200 dark:border-neutral-800"
                        >
                          {r.release_type || "Single"}
                        </Badge>
                        {r.completion_email_sent_at && (
                          <span className="text-[11px] text-neutral-500 dark:text-neutral-400 inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3 text-black dark:text-white" />
                            Notified
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Card Footer Controls */}
                    <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openReviewDialog(r)}
                        className="flex-1 h-9 rounded-md text-xs font-semibold"
                      >
                        Review &amp; Files
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openReviewDialog(r, true)}
                        className="h-9 px-2.5 rounded-md border-neutral-300 dark:border-neutral-700"
                        title="Edit Metadata"
                        aria-label={`Edit details for ${r.title}`}
                      >
                        <PencilLine className="h-3.5 w-3.5" />
                      </Button>

                      {r.cover_art_url && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={downloadingKey === `${r.id}:cover`}
                          onClick={() =>
                            handleDownload(
                              r.cover_art_url!,
                              `${r.title.replace(/[^a-zA-Z0-9_-]+/g, "_")}_cover.jpg`,
                              `${r.id}:cover`
                            )
                          }
                          className="h-9 px-2.5 rounded-md border-neutral-300 dark:border-neutral-700"
                          title="Download Cover Art"
                          aria-label={`Download cover for ${r.title}`}
                        >
                          {downloadingKey === `${r.id}:cover` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="text-center py-14 px-4 bg-white dark:bg-neutral-950 rounded-md border border-neutral-200 dark:border-neutral-800 space-y-3">
            <Disc className="mx-auto h-10 w-10 text-neutral-400" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-black dark:text-white">
                No releases in {tabs.find((t) => t.key === activeTab)?.label || activeTab}
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                {searchQuery
                  ? "Try clearing your search query or switching to another status filter."
                  : "Submitted releases matching this status will appear here."}
              </p>
            </div>
            {(searchQuery || activeTab !== "all") && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-md"
                onClick={() => {
                  setSearchQuery("");
                  setActiveTab("all");
                }}
              >
                Show All Submissions
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Full Release Review, Edit & Download Dialog */}
      <Dialog
        open={Boolean(selectedRelease)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedReleaseId(null);
            setEditingId(null);
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto rounded-md border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-black dark:text-white">
          {selectedRelease && (() => {
            const r = selectedRelease;
            const isEditing = editingId === r.id;
            const editState = editForms[r.id];
            const currentComment = commentsById[r.id] ?? "";
            const isSavingThis = savingKey?.startsWith(`${r.id}:`) ?? false;
            const trackList = getTrackList(r);

            return (
              <>
                <DialogHeader>
                  <div className="flex items-start gap-4">
                    {r.cover_art_url ? (
                      <img
                        src={r.cover_art_url}
                        alt={r.title}
                        onError={(e) => handleCoverImageError(e)}
                        className="w-16 h-16 rounded-md object-cover border border-neutral-200 dark:border-neutral-800 shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-md bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex items-center justify-center shrink-0">
                        <Music className="h-6 w-6 text-neutral-500" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <DialogTitle className="text-lg font-bold leading-snug">
                          {r.title}
                        </DialogTitle>
                        <Badge variant="outline" className="capitalize text-[11px] rounded-md">
                          {r.release_type || "single"}
                        </Badge>
                        <Badge className={`border text-[11px] rounded-md ${statusBadgeClasses(r.status)}`}>
                          {statusBadgeLabel(r.status)}
                        </Badge>
                      </div>
                      <DialogDescription className="text-xs text-neutral-600 dark:text-neutral-400">
                        {r.artist_name}
                        {r.profile_email ? ` · ${r.profile_email}` : ""}
                        {r.release_date ? ` · Release Date ${String(r.release_date).slice(0, 10)}` : ""}
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>

                <div className="space-y-5 pt-2">
                  {/* Quick Action Toolbar inside Dialog */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-200 dark:border-neutral-800">
                    <div className="flex flex-wrap items-center gap-2">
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
                          className="rounded-md text-xs"
                        >
                          {downloadingKey === `${r.id}:cover` ? (
                            <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5 mr-1.5" />
                          )}
                          Download Cover
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          isEditing ? setEditingId(null) : startEditing(r)
                        }
                        className="rounded-md text-xs"
                      >
                        <PencilLine className="h-3.5 w-3.5 mr-1.5" />
                        {isEditing ? "Cancel Edit" : "Edit Details"}
                      </Button>
                    </div>

                    {r.completion_email_sent_at && (
                      <span className="text-xs text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5 text-black dark:text-white" />
                        Delivery email sent
                      </span>
                    )}
                  </div>

                  {/* Metadata View or Edit Form */}
                  <div className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 p-4 space-y-4">
                    {isEditing && editState ? (
                      <div className="space-y-3">
                        <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                          Correct Release Details
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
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
                          <div className="space-y-1">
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
                          <div className="space-y-1">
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
                          <div className="space-y-1">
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
                          <div className="space-y-1">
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
                          <div className="space-y-1">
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
                                <span className="text-xs font-mono text-neutral-500 w-6 tabular-nums">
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

                        <div className="flex justify-end pt-1">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isSavingThis}
                            onClick={() => submitReviewAction(r)}
                            className="rounded-md"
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
                          <span className="text-neutral-500 dark:text-neutral-400 block">Producer</span>
                          <span className="font-medium text-black dark:text-white">
                            {r.producer_name || "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-neutral-500 dark:text-neutral-400 block">Legal / Rights Name</span>
                          <span className="font-medium text-black dark:text-white">
                            {r.legal_name || "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-neutral-500 dark:text-neutral-400 block">Language(s)</span>
                          <span className="font-medium text-black dark:text-white">
                            {Array.isArray(r.language) && r.language.length > 0
                              ? r.language.join(", ")
                              : "English"}
                          </span>
                        </div>
                        <div>
                          <span className="text-neutral-500 dark:text-neutral-400 block">Account Name</span>
                          <span className="font-medium text-black dark:text-white">
                            {r.profile_name || "—"}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Audio Tracks */}
                    <div className="space-y-2 pt-3 border-t border-neutral-200 dark:border-neutral-800">
                      <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        Audio Tracks ({trackList.length})
                      </p>
                      {trackList.length === 0 ? (
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">
                          No audio files attached.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {trackList.map((tr) => (
                            <div
                              key={tr.id || tr.track_number}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 px-3 py-2 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="font-mono text-neutral-500 tabular-nums">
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
                                  className="h-7 text-xs shrink-0 rounded-md"
                                >
                                  {downloadingKey === `${r.id}:tr:${tr.track_number}` ? (
                                    <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                                  ) : (
                                    <Download className="h-3 w-3 mr-1" />
                                  )}
                                  Download Audio
                                </Button>
                              ) : (
                                <span className="text-neutral-500">No file URL</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Comments */}
                  <div className="space-y-2">
                    <Label htmlFor={`comments-${r.id}`} className="text-xs font-semibold">
                      Admin Comments / Feedback (visible to the artist)
                    </Label>
                    <Textarea
                      id={`comments-${r.id}`}
                      rows={3}
                      placeholder="Add notes about manual edits, delivery status, or what the artist must fix if rejected..."
                      value={currentComment}
                      onChange={(e) =>
                        setCommentsById((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                    />
                  </div>

                  {/* Status Actions */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSavingThis}
                      onClick={() => submitReviewAction(r, "in_review")}
                      className="gap-1.5 rounded-md"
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
                      className="gap-1.5 rounded-md"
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
                      className="gap-1.5 rounded-md"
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
                        className="gap-1.5 text-neutral-500 hover:text-black dark:hover:text-white rounded-md ml-auto"
                      >
                        <Clock className="h-3.5 w-3.5" />
                        Move to Pending
                      </Button>
                    )}
                  </div>
                </div>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </AdminWorkspaceLayout>
  );
};

export default Admin;
