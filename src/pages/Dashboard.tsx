import { useEffect, useState, useMemo, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { neon } from "@/integrations/neon/client";
import { handleCoverImageError } from "@/lib/r2Upload";
import { useAuth } from "@/contexts/AuthContext";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import {
  BadgeCheck,
  Disc,
  Plus,
  Wallet,
  Bell,
  Check,
  Trash2,
  CheckCircle,
  LogOut,
  Search,
  Menu,
  X,
  AlertCircle,
  Activity,
  ChevronDown,
  ChevronUp,
  Link2,
  Home,
} from "lucide-react";
import { DistributionEngineModal } from "@/components/once/DistributionEngineModal";
import { ArtistAnalyticsSection } from "@/components/once/ArtistAnalyticsSection";
import { ReleaseSubmissionTracker } from "@/components/once/ReleaseSubmissionTracker";
import { onceApi } from "@/services/onceApi";
import { fetchMyMusicReleases } from "@/services/releaseSubmission";
import { ReleaseStatusTrackerState } from "@/lib/releaseStatusTracking";
import type { OnceDistributionReleaseRecord } from "../../../server/once/types";

type Release = {
  id: string;
  title: string;
  artist_name: string;
  release_type: string | null;
  release_date: string | null;
  cover_art_url: string | null;
  status: string | null;
  genre: string | null;
  admin_comments?: string | null;
  updated_at: string | null;
};

type StatusFilter =
  | "all"
  | "draft"
  | "sent_to_review"
  | "under_review"
  | "approved"
  | "delivered"
  | "rejected";

type ActiveView =
  | "releases"
  | "dashboard"
  | "submissions"
  | "notifications"
  | "wallet"
  | "verification";

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "All statuses" },
  { value: "draft", label: "Draft" },
  { value: "sent_to_review", label: "Sent to Review" },
  { value: "under_review", label: "Under review" },
  { value: "approved", label: "Approved" },
  { value: "delivered", label: "Delivered" },
  { value: "rejected", label: "Rejected" },
];

const formatSlashDate = (iso?: string | null): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

const formatUpdated = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const statusLabel = (status: string | null): string => {
  switch ((status || "").toLowerCase()) {
    case "live":
    case "distributed":
    case "delivered":
      return "Delivered";
    case "approved":
      return "Approved";
    case "under_review":
    case "in_review":
    case "processing":
      return "Under review";
    case "pending":
    case "pending_submission":
    case "queued":
      return "Sent to Review";
    case "draft":
    case "unpaid":
      return "Draft";
    case "rejected":
    case "failed":
      return "Rejected";
    default:
      return status ?? "Unknown";
  }
};

const matchesStatusFilter = (status: string | null, filter: StatusFilter): boolean => {
  if (filter === "all") return true;
  const s = (status || "").toLowerCase();
  switch (filter) {
    case "draft":
      return s === "draft" || s === "unpaid";
    case "sent_to_review":
      return s === "pending" || s === "pending_submission" || s === "queued";
    case "under_review":
      return s === "under_review" || s === "in_review" || s === "processing";
    case "approved":
      return s === "approved";
    case "delivered":
      return s === "delivered" || s === "live" || s === "distributed";
    case "rejected":
      return s === "rejected" || s === "failed";
    default:
      return true;
  }
};

const statusPillClass = (status: string | null): string => {
  const s = (status || "").toLowerCase();
  if (s === "rejected" || s === "failed") {
    return "border-red-600 text-red-700 dark:border-red-500 dark:text-red-400";
  }
  if (s === "delivered" || s === "live" || s === "distributed" || s === "approved") {
    return "border-black text-black dark:border-white dark:text-white";
  }
  return "border-neutral-400 text-neutral-700 dark:border-neutral-600 dark:text-neutral-300";
};

const formatReleaseTypeLabel = (releaseType: string | null): string => {
  const t = (releaseType || "single").toLowerCase();
  if (t === "ep") return "EP";
  if (t === "album") return "Album";
  return "Single";
};

const Dashboard = () => {
  const { user, loading: authLoading, signOut } = useAuth();
  const [profile, setProfile] = useState<any>(null);
  const [releases, setReleases] = useState<Release[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [statusDropdownOpen, setStatusDropdownOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const navigate = useNavigate();
  const { toast } = useToast();
  const [engineModalOpen, setEngineModalOpen] = useState(false);
  const [activeEngineRelease, setActiveEngineRelease] = useState<OnceDistributionReleaseRecord | null>(null);
  const [onceReleasesMap, setOnceReleasesMap] = useState<Record<string, OnceDistributionReleaseRecord>>({});
  const [onceReleasesList, setOnceReleasesList] = useState<OnceDistributionReleaseRecord[]>([]);
  const [drafts, setDrafts] = useState<OnceDistributionReleaseRecord[]>([]);
  const [selectedAnalyticsReleaseId, setSelectedAnalyticsReleaseId] = useState<string | null>(null);
  const [syncingStatuses, setSyncingStatuses] = useState(false);
  const [lastStatusSyncAt, setLastStatusSyncAt] = useState<string | null>(null);
  const [notificationFilter, setNotificationFilter] = useState<"all" | "unread" | "releases" | "payments">("all");
  const [submissionSearchQuery, setSubmissionSearchQuery] = useState("");

  const [activeTab, setActiveTab] = useState<ActiveView>("releases");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    music: true,
    analytics: false,
    royalties: false,
    profile: false,
    language: false,
  });
  const [languagePref, setLanguagePref] = useState("English");

  const statusTrackerRef = useRef(new ReleaseStatusTrackerState());
  const onceReleasesRef = useRef<OnceDistributionReleaseRecord[]>([]);
  const statusDropdownRef = useRef<HTMLDivElement | null>(null);

  const unreadNotifCount = useMemo(() => {
    return notifications.filter((n) => !n.is_read).length;
  }, [notifications]);

  useEffect(() => {
    if (!statusDropdownOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (statusDropdownRef.current && !statusDropdownRef.current.contains(e.target as Node)) {
        setStatusDropdownOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStatusDropdownOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [statusDropdownOpen]);

  const toggleMenuGroup = (group: string) => {
    setExpandedGroups((prev) => ({ ...prev, [group]: !prev[group] }));
  };

  const openReleaseAnalytics = (onceReleaseId: string) => {
    setSelectedAnalyticsReleaseId(onceReleaseId);
    setActiveTab("dashboard");
  };

  const openDistributionModal = (r: Release) => {
    const match = onceReleasesMap[r.id] || {
      id: r.id,
      release_id: r.id,
      user_id: user?.id || "",
      title: r.title,
      primary_artist: r.artist_name,
      release_type: r.release_type || "single",
      cover_art_url: r.cover_art_url || undefined,
      metadata: {},
      distribution_store_ids: [1, 9, 13, 319, 17, 14, 309],
      store_statuses: [],
      artist_profiles: [],
      status: r.status || "draft",
      is_ai_detected: false,
      acr_matched: false,
      credit_cost: 1,
      credits_debited: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    setActiveEngineRelease(match);
    setEngineModalOpen(true);
  };

  const handleShareRelease = async (r: Release) => {
    const shareUrl = `${window.location.origin}/dashboard?release=${encodeURIComponent(r.id)}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
      toast({
        title: "Share link copied",
        description: `Link for "${r.title}" copied to clipboard.`,
      });
    } catch {
      toast({
        title: "Release link ready",
        description: shareUrl,
      });
    }
  };

  const fetchNotifications = async (userId: string) => {
    let loadedNotifications: any[] | null = null;
    try {
      const apiRes = await onceApi.listNotifications().catch(() => null);
      if (apiRes && Array.isArray(apiRes.notifications) && apiRes.notifications.length > 0) {
        loadedNotifications = apiRes.notifications;
      }
    } catch {
      // fallback to direct Neon query
    }

    if (!loadedNotifications) {
      try {
        const { data: notifData } = await neon
          .from("notifications")
          .select("*")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(50);

        if (notifData) {
          loadedNotifications = notifData;
        }
      } catch {
        // ignore
      }
    }

    if (loadedNotifications) {
      setNotifications(loadedNotifications);
      const notifToasts = statusTrackerRef.current.syncNotifications(loadedNotifications);
      for (const t of notifToasts) {
        toast(t);
      }
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    try {
      await onceApi.markNotificationRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );
      toast({ title: "Marked as read" });
    } catch (err: any) {
      toast({ title: "Could not mark as read", description: err.message, variant: "destructive" });
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      await onceApi.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      toast({ title: "All cleared", description: "All notifications marked as read." });
    } catch (err: any) {
      toast({ title: "Could not mark all as read", description: err.message, variant: "destructive" });
    }
  };

  const fetchUserData = async (userId: string) => {
    try {
      const { data: roleRows } = await neon
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      let admin = Boolean(roleRows?.some((r: { role?: string }) => r.role === "admin"));
      if (!admin) {
        try {
          const { data: { session } } = await neon.auth.getSession();
          if (session?.access_token) {
            const res = await fetch("/api/auth/admin-status", {
              headers: { Authorization: `Bearer ${session.access_token}` },
            });
            if (res.ok) {
              const payload = (await res.json()) as { isAdmin?: boolean };
              admin = Boolean(payload?.isAdmin);
            }
          }
        } catch {
          // Ignore status fallback failure
        }
      }
      if (admin) {
        navigate("/admin", { replace: true });
        return;
      }
    } catch {
      // Non-admin fallback
    }

    const [
      { data: profileData },
      { data: releasesData, error: releasesError },
      onceList,
      draftList,
    ] = await Promise.all([
      neon.from("profiles").select("*").eq("id", userId).maybeSingle(),
      fetchMyMusicReleases<Release>(userId),
      onceApi.listReleases(userId).catch(() => [] as OnceDistributionReleaseRecord[]),
      onceApi.listDrafts().catch(() => [] as OnceDistributionReleaseRecord[]),
    ]);

    if (releasesError) {
      toast({
        title: "Could not load releases",
        description: releasesError.message,
        variant: "destructive",
      });
    }

    setProfile(profileData);
    setReleases(releasesData ?? []);

    const map: Record<string, OnceDistributionReleaseRecord> = {};
    for (const r of onceList || []) {
      if (r.release_id) map[r.release_id] = r;
      map[r.id] = r;
    }
    onceReleasesRef.current = onceList || [];
    setOnceReleasesList(onceList || []);
    setOnceReleasesMap(map);
    setDrafts(draftList || []);
    setLastStatusSyncAt(new Date().toISOString());

    const snapshots = [
      ...(releasesData ?? []).map((mr) => {
        const matchedOnce = map[mr.id];
        let effectiveStatus = mr.status || matchedOnce?.status || "";
        if (matchedOnce) {
          const mrUpdated = mr.updated_at ? new Date(mr.updated_at).getTime() : 0;
          const onceUpdated = matchedOnce.updated_at ? new Date(matchedOnce.updated_at).getTime() : 0;
          if (onceUpdated >= mrUpdated && matchedOnce.status && matchedOnce.status !== "draft") {
            effectiveStatus = matchedOnce.status;
          }
        }
        return {
          canonicalId: mr.id,
          title: mr.title || matchedOnce?.title || "Release",
          status: effectiveStatus,
          reason: mr.admin_comments || matchedOnce?.submission_error || matchedOnce?.review_notes,
        };
      }),
      ...(onceList || [])
        .filter((r) => !r.release_id && r.status !== "draft")
        .map((r) => ({
          canonicalId: r.id,
          title: r.title || "Release",
          status: r.status,
          reason: r.submission_error || r.review_notes,
        })),
    ];

    const statusToasts = statusTrackerRef.current.syncReleases(snapshots);
    for (const t of statusToasts) {
      toast(t);
    }

    await fetchNotifications(userId);
  };

  const refreshSubmissionStatuses = async (syncLiveOnce = false) => {
    if (!user) return;
    setSyncingStatuses(true);
    try {
      if (syncLiveOnce) {
        const activeOnce = onceReleasesList.filter(
          (r) =>
            r.once_release_id &&
            ["pending", "queued", "processing", "under_review", "in_review", "approved"].includes(
              (r.status || "").toLowerCase()
            )
        );
        await Promise.all(
          activeOnce.slice(0, 6).map((r) =>
            onceApi.getReleaseStatus(r.once_release_id!).catch(() => null)
          )
        );
      }
      await fetchUserData(user.id);
    } finally {
      setSyncingStatuses(false);
    }
  };

  const syncSingleOnceRelease = async (onceReleaseId: string) => {
    if (!user) return;
    try {
      const live = await onceApi.getReleaseStatus(onceReleaseId);
      toast({
        title: "Status synced",
        description: `Current status: ${statusLabel(live.aggregateStatus)}`,
      });
      await fetchUserData(user.id);
    } catch (err: any) {
      toast({
        title: "Sync unavailable",
        description: err?.message || "Could not reach distribution status service right now.",
        variant: "destructive",
      });
    }
  };

  const handleDeleteDraft = async (draftId: string, title: string) => {
    try {
      await onceApi.deleteDraft(draftId);
      setDrafts((prev) => prev.filter((d) => d.id !== draftId));
      toast({ title: "Draft removed", description: `"${title}" draft was deleted.` });
    } catch (err: any) {
      toast({ title: "Could not delete draft", description: err.message, variant: "destructive" });
    }
  };

  const handleSignOut = async () => {
    await signOut();
    toast({ title: "Signed out successfully" });
    navigate("/auth", { replace: true });
  };

  const userId = user?.id;

  useEffect(() => {
    if (authLoading) return;
    if (!userId) {
      navigate("/auth");
      return;
    }
    setLoading(true);
    fetchUserData(userId).finally(() => setLoading(false));

    const backgroundPollTimer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const activeOnce = onceReleasesRef.current.filter(
        (r) =>
          r.once_release_id &&
          ["pending", "queued", "processing", "under_review", "in_review", "approved"].includes(
            (r.status || "").toLowerCase()
          )
      );
      void Promise.all(
        activeOnce.slice(0, 6).map((r) =>
          onceApi.getReleaseStatus(r.once_release_id!).catch(() => null)
        )
      ).then(() => {
        void fetchUserData(userId);
      });
    }, 30000);

    return () => {
      window.clearInterval(backgroundPollTimer);
    };
  }, [userId, authLoading, navigate]);

  const filteredReleases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return releases.filter((r) => {
      if (!matchesStatusFilter(r.status, statusFilter)) return false;
      if (!q) return true;
      return (
        (r.title ?? "").toLowerCase().includes(q) ||
        (r.artist_name ?? "").toLowerCase().includes(q) ||
        (r.id ?? "").toLowerCase().includes(q)
      );
    });
  }, [releases, searchQuery, statusFilter]);

  const filteredDrafts = useMemo(() => {
    if (statusFilter !== "all" && statusFilter !== "draft") return [];
    const q = searchQuery.trim().toLowerCase();
    return drafts.filter((d) => {
      if (!q) return true;
      return (
        (d.title ?? "").toLowerCase().includes(q) ||
        (d.primary_artist ?? "").toLowerCase().includes(q)
      );
    });
  }, [drafts, searchQuery, statusFilter]);

  const activeStatusLabel =
    STATUS_OPTIONS.find((o) => o.value === statusFilter)?.label || "All statuses";

  const breadcrumbText = useMemo(() => {
    switch (activeTab) {
      case "releases":
        return "Music > Releases";
      case "submissions":
        return "Music > Submissions Tracker";
      case "dashboard":
        return "Analytics > Overview";
      case "wallet":
        return "Royalties > Wallet";
      case "verification":
        return "Settings > Profile";
      case "notifications":
        return "Account > Notifications";
      default:
        return "Music > Releases";
    }
  }, [activeTab]);

  if (loading) {
    return (
      <div className="min-h-screen bg-white dark:bg-neutral-950 text-black dark:text-white flex flex-col">
        <header className="h-16 bg-black text-white px-4 sm:px-8 flex items-center justify-between border-b border-neutral-800">
          <Skeleton className="h-6 w-28 bg-white/20" />
          <Skeleton className="h-8 w-16 bg-white/20" />
        </header>
        <div className="max-w-5xl mx-auto w-full px-4 sm:px-8 py-8 space-y-6">
          <Skeleton className="h-4 w-32" />
          <div className="flex items-center justify-between">
            <Skeleton className="h-9 w-36" />
            <Skeleton className="h-10 w-36" />
          </div>
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8 pt-2">
            <Skeleton className="aspect-square w-full" />
            <Skeleton className="aspect-square w-full" />
            <Skeleton className="aspect-square w-full hidden sm:block" />
          </div>
        </div>
      </div>
    );
  }

  const renderMenuItems = (isMobileOverlay: boolean) => (
    <div className="flex flex-col h-full text-white">
      <div className="flex-1 px-5 py-6 space-y-2 overflow-y-auto">
        {/* Music */}
        <div>
          <button
            type="button"
            onClick={() => toggleMenuGroup("music")}
            className="w-full flex items-center justify-between py-3 text-base font-medium text-white hover:text-neutral-300 transition-colors"
          >
            <span className={activeTab === "releases" || activeTab === "submissions" ? "text-white font-semibold" : "text-neutral-200"}>
              Music
            </span>
            {expandedGroups.music ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {expandedGroups.music && (
            <div className="pl-3 pb-2 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("releases");
                  setStatusFilter("all");
                  if (isMobileOverlay) setMobileMenuOpen(false);
                }}
                className={`w-full text-left py-2 px-3 rounded-md text-sm transition-colors ${
                  activeTab === "releases" && statusFilter === "all"
                    ? "bg-white text-black font-medium"
                    : "text-neutral-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                Releases
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isMobileOverlay) setMobileMenuOpen(false);
                  navigate("/upload-release");
                }}
                className="w-full text-left py-2 px-3 rounded-md text-sm text-neutral-300 hover:bg-white/10 hover:text-white transition-colors"
              >
                New release
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("submissions");
                  if (isMobileOverlay) setMobileMenuOpen(false);
                }}
                className={`w-full text-left py-2 px-3 rounded-md text-sm transition-colors ${
                  activeTab === "submissions"
                    ? "bg-white text-black font-medium"
                    : "text-neutral-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                Submissions tracker
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isMobileOverlay) setMobileMenuOpen(false);
                  navigate("/playlists");
                }}
                className="w-full text-left py-2 px-3 rounded-md text-sm text-neutral-300 hover:bg-white/10 hover:text-white transition-colors"
              >
                My playlists
              </button>
            </div>
          )}
        </div>

        {/* Analytics */}
        <div>
          <button
            type="button"
            onClick={() => toggleMenuGroup("analytics")}
            className="w-full flex items-center justify-between py-3 text-base font-medium text-white hover:text-neutral-300 transition-colors"
          >
            <span className={activeTab === "dashboard" ? "text-white font-semibold" : "text-neutral-200"}>
              Analytics
            </span>
            {expandedGroups.analytics ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {expandedGroups.analytics && (
            <div className="pl-3 pb-2 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("dashboard");
                  if (isMobileOverlay) setMobileMenuOpen(false);
                }}
                className={`w-full text-left py-2 px-3 rounded-md text-sm transition-colors ${
                  activeTab === "dashboard"
                    ? "bg-white text-black font-medium"
                    : "text-neutral-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                Overview
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isMobileOverlay) setMobileMenuOpen(false);
                  navigate("/dashboard/analytics");
                }}
                className="w-full text-left py-2 px-3 rounded-md text-sm text-neutral-300 hover:bg-white/10 hover:text-white transition-colors"
              >
                Full analytics
              </button>
            </div>
          )}
        </div>

        {/* Royalties */}
        <div>
          <button
            type="button"
            onClick={() => toggleMenuGroup("royalties")}
            className="w-full flex items-center justify-between py-3 text-base font-medium text-white hover:text-neutral-300 transition-colors"
          >
            <span className={activeTab === "wallet" ? "text-white font-semibold" : "text-neutral-200"}>
              Royalties
            </span>
            {expandedGroups.royalties ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {expandedGroups.royalties && (
            <div className="pl-3 pb-2 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("wallet");
                  if (isMobileOverlay) setMobileMenuOpen(false);
                }}
                className={`w-full text-left py-2 px-3 rounded-md text-sm transition-colors ${
                  activeTab === "wallet"
                    ? "bg-white text-black font-medium"
                    : "text-neutral-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                Royalty wallet
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isMobileOverlay) setMobileMenuOpen(false);
                  navigate("/dashboard/royalties");
                }}
                className="w-full text-left py-2 px-3 rounded-md text-sm text-neutral-300 hover:bg-white/10 hover:text-white transition-colors"
              >
                Payout requests
              </button>
            </div>
          )}
        </div>

        {/* Settings section */}
        <div className="pt-6 pb-1">
          <p className="text-xs font-medium text-neutral-400">Settings</p>
        </div>

        {/* Profile */}
        <div>
          <button
            type="button"
            onClick={() => toggleMenuGroup("profile")}
            className="w-full flex items-center justify-between py-3 text-base font-medium text-white hover:text-neutral-300 transition-colors"
          >
            <span className={activeTab === "verification" ? "text-white font-semibold" : "text-neutral-200"}>
              Profile
            </span>
            {expandedGroups.profile ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {expandedGroups.profile && (
            <div className="pl-3 pb-2 space-y-1">
              <button
                type="button"
                onClick={() => {
                  if (isMobileOverlay) setMobileMenuOpen(false);
                  navigate("/settings");
                }}
                className="w-full text-left py-2 px-3 rounded-md text-sm text-neutral-300 hover:bg-white/10 hover:text-white transition-colors"
              >
                Account settings
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("verification");
                  if (isMobileOverlay) setMobileMenuOpen(false);
                }}
                className={`w-full text-left py-2 px-3 rounded-md text-sm transition-colors ${
                  activeTab === "verification"
                    ? "bg-white text-black font-medium"
                    : "text-neutral-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                Artist verification
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isMobileOverlay) setMobileMenuOpen(false);
                  navigate("/spotify-claim");
                }}
                className="w-full text-left py-2 px-3 rounded-md text-sm text-neutral-300 hover:bg-white/10 hover:text-white transition-colors"
              >
                Claim Spotify
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isMobileOverlay) setMobileMenuOpen(false);
                  navigate("/boomplay-claim");
                }}
                className="w-full text-left py-2 px-3 rounded-md text-sm text-neutral-300 hover:bg-white/10 hover:text-white transition-colors"
              >
                Claim Boomplay
              </button>
            </div>
          )}
        </div>

        {/* Language */}
        <div>
          <button
            type="button"
            onClick={() => toggleMenuGroup("language")}
            className="w-full flex items-center justify-between py-3 text-base font-medium text-white hover:text-neutral-300 transition-colors"
          >
            <span className="text-neutral-200">Language</span>
            {expandedGroups.language ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {expandedGroups.language && (
            <div className="pl-3 pb-2 space-y-1">
              {["English", "Bemba", "Nyanja"].map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => {
                    setLanguagePref(lang);
                    toast({ title: "Language selected", description: `Interface language set to ${lang}.` });
                    if (isMobileOverlay) setMobileMenuOpen(false);
                  }}
                  className={`w-full text-left py-2 px-3 rounded-md text-sm transition-colors ${
                    languagePref === lang
                      ? "bg-white text-black font-medium"
                      : "text-neutral-300 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom utilities */}
      <div className="p-5 border-t border-white/15 space-y-2">
        <button
          type="button"
          onClick={() => {
            setActiveTab("notifications");
            if (isMobileOverlay) setMobileMenuOpen(false);
          }}
          className="w-full flex items-center justify-between py-2.5 px-3 rounded-md text-sm text-neutral-200 hover:bg-white/10 hover:text-white transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <Bell className="h-4 w-4" />
            Notifications
          </span>
          {unreadNotifCount > 0 && (
            <span className="bg-white text-black text-xs font-semibold px-2 py-0.5 rounded-full tabular-nums">
              {unreadNotifCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={handleSignOut}
          className="w-full flex items-center gap-2.5 py-2.5 px-3 rounded-md text-sm text-neutral-200 hover:bg-white/10 hover:text-white transition-colors"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <>
      <Helmet>
        <title>ZedBute | Releases</title>
        <meta name="description" content="Manage your music releases and distribution." />
      </Helmet>

      <div className="min-h-screen bg-white dark:bg-neutral-950 text-black dark:text-white flex flex-col md:flex-row">
        {/* Desktop Sidebar */}
        <aside className="hidden md:flex w-64 bg-black text-white flex-col shrink-0 border-r border-neutral-800 sticky top-0 h-screen">
          <div className="h-16 px-6 flex items-center border-b border-white/15">
            <Link to="/dashboard" className="text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              ZedBute
            </Link>
          </div>
          {renderMenuItems(false)}
        </aside>

        {/* Main Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Header Bar (Matches reference top bar on mobile; utility strip on desktop) */}
          <header className="h-16 bg-black text-white px-4 sm:px-8 flex items-center justify-between sticky top-0 z-40 border-b border-neutral-800">
            <Link
              to="/dashboard"
              className="md:hidden text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            >
              ZedBute
            </Link>
            <span className="hidden md:inline text-sm text-neutral-300 truncate">
              {profile?.full_name || user?.email}
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("notifications");
                  setMobileMenuOpen(false);
                }}
                className={`relative p-2 rounded-none border transition-colors flex items-center justify-center ${
                  activeTab === "notifications"
                    ? "bg-white text-black border-white"
                    : "bg-black text-white border-white/25 hover:border-white"
                }`}
                aria-label="View notifications"
                title="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 bg-white text-black text-[10px] font-bold w-4 h-4 rounded-none flex items-center justify-center border border-black tabular-nums">
                    {unreadNotifCount > 9 ? "9+" : unreadNotifCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className="md:hidden p-2 text-white hover:bg-white/10 rounded-md transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
                aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
                aria-expanded={mobileMenuOpen}
              >
                {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
              </button>
            </div>
          </header>

          {/* Mobile Fullscreen Navigation Overlay (Screenshot 2 Layout) */}
          {mobileMenuOpen && (
            <div className="fixed inset-0 top-16 z-30 bg-black text-white md:hidden flex flex-col overflow-y-auto">
              {renderMenuItems(true)}
            </div>
          )}

          {/* Main Workspace Content */}
          <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-10 flex flex-col">
            <div className="flex-1">
              {/* Breadcrumb */}
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-3">
                {breadcrumbText}
              </p>

              {activeTab === "releases" && (
                <div>
                  {/* Header Row: Releases + New release */}
                  <div className="flex items-center justify-between gap-4 mb-6">
                    <h1 className="text-3xl font-normal tracking-tight text-black dark:text-white">
                      Releases
                    </h1>
                    <Button
                      type="button"
                      onClick={() => navigate("/upload-release")}
                      className="bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200 rounded-md px-4 py-2.5 h-10 text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-4 w-4" />
                      New release
                    </Button>
                  </div>

                  {/* Filter by status + Search stacked controls (Screenshots 1 & 3) */}
                  <div className="space-y-3 max-w-2xl mb-8">
                    {/* Floating-label Status Filter */}
                    <div ref={statusDropdownRef} className="relative">
                      <span className="absolute -top-2 left-3 z-10 bg-white dark:bg-neutral-950 px-1 text-xs text-neutral-600 dark:text-neutral-400">
                        Filter by status
                      </span>
                      <button
                        type="button"
                        onClick={() => setStatusDropdownOpen((open) => !open)}
                        aria-haspopup="listbox"
                        aria-expanded={statusDropdownOpen}
                        className="w-full h-12 px-3.5 rounded-md border border-black/70 dark:border-white/50 bg-white dark:bg-neutral-950 text-black dark:text-white text-sm flex items-center justify-between text-left transition-colors"
                      >
                        <span className="truncate">{activeStatusLabel}</span>
                        {statusDropdownOpen ? (
                          <ChevronUp className="h-4 w-4 shrink-0 text-neutral-600 dark:text-neutral-400" />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0 text-neutral-600 dark:text-neutral-400" />
                        )}
                      </button>

                      {statusDropdownOpen && (
                        <div
                          role="listbox"
                          aria-label="Filter by status"
                          className="absolute left-0 right-0 mt-1 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-md shadow-lg py-1 z-30 max-h-72 overflow-y-auto"
                        >
                          {STATUS_OPTIONS.map((opt) => {
                            const selected = statusFilter === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="option"
                                aria-selected={selected}
                                onClick={() => {
                                  setStatusFilter(opt.value);
                                  setStatusDropdownOpen(false);
                                }}
                                className={`w-full text-left px-4 py-3 text-sm transition-colors ${
                                  selected
                                    ? "bg-neutral-100 dark:bg-neutral-800 font-medium text-black dark:text-white"
                                    : "text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Search input */}
                    <div className="relative flex items-center border border-neutral-300 dark:border-neutral-700 rounded-md bg-white dark:bg-neutral-950 px-3.5 h-12">
                      <Search className="h-4 w-4 text-neutral-500 shrink-0 mr-2.5" />
                      <input
                        type="text"
                        placeholder="Search by title, artist or UPC"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full bg-transparent text-sm text-black dark:text-white placeholder:text-neutral-400 focus:outline-none"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery("")}
                          aria-label="Clear search"
                          className="text-neutral-400 hover:text-black dark:hover:text-white p-1"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Releases Catalog (Square Artwork Cards, Screenshots 3 & 4) */}
                  <div data-testid="releases-catalog">
                    {filteredReleases.length === 0 && filteredDrafts.length === 0 ? (
                      <div className="py-16 text-center border border-neutral-200 dark:border-neutral-800 rounded-md space-y-3">
                        <Disc className="mx-auto h-10 w-10 text-neutral-400" />
                        <p className="text-base font-medium text-black dark:text-white">
                          No releases found
                        </p>
                        <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-sm mx-auto">
                          {searchQuery || statusFilter !== "all"
                            ? "Try clearing your search or status filter."
                            : "Upload your first single, EP, or album to get started."}
                        </p>
                        <Button
                          type="button"
                          onClick={() => navigate("/upload-release")}
                          className="bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200 rounded-md px-5 h-10 text-sm font-medium inline-flex items-center gap-2"
                        >
                          <Plus className="h-4 w-4" />
                          New release
                        </Button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-10">
                        {filteredDrafts.map((d) => (
                          <article key={`draft-${d.id}`} className="group flex flex-col">
                            <div
                              onClick={() => navigate(`/upload-release?draftId=${encodeURIComponent(d.id)}`)}
                              className="relative w-full aspect-square bg-neutral-100 dark:bg-neutral-900 overflow-hidden cursor-pointer border border-neutral-200 dark:border-neutral-800"
                            >
                              {d.cover_art_url ? (
                                <img
                                  src={d.cover_art_url}
                                  alt={d.title || "Untitled Draft"}
                                  referrerPolicy="no-referrer"
                                  onError={(e) => handleCoverImageError(e)}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-neutral-400">
                                  <Disc className="h-14 w-14 stroke-[1.25]" />
                                </div>
                              )}
                            </div>

                            <div className="pt-3.5 space-y-1">
                              <h2 className="text-lg font-medium text-black dark:text-white leading-snug truncate">
                                {d.title || "Untitled Draft"}
                              </h2>
                              <p className="text-sm text-neutral-600 dark:text-neutral-400 truncate">
                                {d.primary_artist || "Artist pending"}
                              </p>
                              <p className="text-sm text-neutral-600 dark:text-neutral-400 tabular-nums">
                                {formatReleaseTypeLabel(d.release_type)} - Step {d.current_step || 1} of 5
                              </p>
                              <p className="text-sm text-neutral-600 dark:text-neutral-400 pt-2 tabular-nums">
                                Last modified: {formatSlashDate(d.updated_at)}
                              </p>
                              <div className="pt-1.5 flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
                                  <span>Status:</span>
                                  <span className="inline-flex items-center px-3 py-0.5 rounded-full border border-neutral-400 text-neutral-700 dark:border-neutral-600 dark:text-neutral-300 text-xs font-medium whitespace-nowrap">
                                    Draft
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => navigate(`/upload-release?draftId=${encodeURIComponent(d.id)}`)}
                                    className="text-xs font-medium underline underline-offset-4 text-black dark:text-white hover:opacity-75"
                                  >
                                    Resume
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteDraft(d.id, d.title || "Untitled")}
                                    aria-label={`Delete draft ${d.title || "Untitled"}`}
                                    className="text-neutral-500 hover:text-red-600 p-1"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </article>
                        ))}

                        {filteredReleases.map((r) => {
                          const matchedOnce = onceReleasesMap[r.id];
                          const metadataTracks = Array.isArray((matchedOnce?.metadata as any)?.tracks)
                            ? (matchedOnce?.metadata as any).tracks.length
                            : null;
                          const trackLabel = metadataTracks
                            ? `${metadataTracks} Tracks`
                            : (r.release_type || "single").toLowerCase() === "single"
                            ? "1 Tracks"
                            : formatReleaseTypeLabel(r.release_type);
                          const displayStatus = statusLabel(r.status);
                          const isUnpaid = (r.status || "").toLowerCase() === "unpaid";

                          return (
                            <article key={r.id} className="group flex flex-col">
                              <div
                                onClick={() => {
                                  if (isUnpaid) {
                                    navigate(`/payment?type=release&releaseId=${r.id}`);
                                  } else {
                                    openDistributionModal(r);
                                  }
                                }}
                                className="relative w-full aspect-square bg-neutral-100 dark:bg-neutral-900 overflow-hidden cursor-pointer border border-neutral-200 dark:border-neutral-800"
                              >
                                {r.cover_art_url ? (
                                  <img
                                    src={r.cover_art_url}
                                    alt={r.title}
                                    referrerPolicy="no-referrer"
                                    onError={(e) => handleCoverImageError(e)}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-neutral-400">
                                    <Disc className="h-14 w-14 stroke-[1.25]" />
                                  </div>
                                )}

                                {!isUnpaid && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleShareRelease(r);
                                    }}
                                    className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-white text-black px-3 py-1.5 text-xs font-medium shadow-md hover:bg-neutral-100 transition-colors whitespace-nowrap"
                                  >
                                    <Link2 className="h-3.5 w-3.5" />
                                    Share Link
                                  </button>
                                )}
                              </div>

                              <div className="pt-3.5 space-y-1">
                                <h2 className="text-lg font-medium text-black dark:text-white leading-snug truncate">
                                  {r.title}
                                </h2>
                                <p className="text-sm text-neutral-600 dark:text-neutral-400 truncate">
                                  {r.artist_name}
                                </p>
                                <p className="text-sm text-neutral-600 dark:text-neutral-400 tabular-nums">
                                  {formatReleaseTypeLabel(r.release_type)} - {trackLabel}
                                  {r.release_date ? ` - ${formatSlashDate(r.release_date)}` : ""}
                                </p>
                                <p className="text-sm text-neutral-600 dark:text-neutral-400 pt-2 tabular-nums">
                                  Last modified: {formatSlashDate(r.updated_at)}
                                </p>

                                <div className="pt-1.5 flex items-center justify-between gap-2 flex-wrap">
                                  <div className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
                                    <span>Status:</span>
                                    <span
                                      className={`inline-flex items-center px-3 py-0.5 rounded-full border text-xs font-medium whitespace-nowrap ${statusPillClass(
                                        r.status
                                      )}`}
                                    >
                                      {displayStatus}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-3 text-xs font-medium">
                                    {isUnpaid ? (
                                      <button
                                        type="button"
                                        onClick={() => navigate(`/payment?type=release&releaseId=${r.id}`)}
                                        className="underline underline-offset-4 text-black dark:text-white hover:opacity-75 whitespace-nowrap"
                                      >
                                        Pay Now
                                      </button>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => openDistributionModal(r)}
                                          className="underline underline-offset-4 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white whitespace-nowrap"
                                        >
                                          Details
                                        </button>
                                        {matchedOnce?.once_release_id && (
                                          <button
                                            type="button"
                                            onClick={() => openReleaseAnalytics(matchedOnce.once_release_id!)}
                                            className="underline underline-offset-4 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white whitespace-nowrap"
                                          >
                                            Analytics
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => navigate(`/upload-release?id=${r.id}`)}
                                          className="underline underline-offset-4 text-black dark:text-white hover:opacity-75 whitespace-nowrap"
                                        >
                                          Edit
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </div>

                                {r.admin_comments && (
                                  <p className="text-xs text-neutral-500 dark:text-neutral-400 pt-1 line-clamp-2">
                                    Note: {r.admin_comments}
                                  </p>
                                )}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === "dashboard" && (
                <div id="artist-analytics" className="space-y-6">
                  <div className="flex items-center justify-between gap-4">
                    <h1 className="text-3xl font-normal tracking-tight text-black dark:text-white">
                      Overview & Analytics
                    </h1>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setActiveTab("releases")}
                      className="rounded-md border-neutral-300 dark:border-neutral-700 text-sm whitespace-nowrap shrink-0"
                    >
                      Back to Releases
                    </Button>
                  </div>
                  <ArtistAnalyticsSection externalReleaseId={selectedAnalyticsReleaseId} />
                </div>
              )}

              {activeTab === "submissions" && (
                <Card className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-md p-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-5">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-black text-white dark:bg-white dark:text-black rounded-md flex items-center justify-center shrink-0">
                        <Activity className="h-5 w-5" />
                      </div>
                      <div>
                        <h1 className="text-xl font-semibold text-black dark:text-white">
                          Music Submissions Status & Tracker
                        </h1>
                        <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5">
                          Real-time tracking for all music releases and submissions.
                        </p>
                      </div>
                    </div>
                    <div className="w-full sm:w-80">
                      <div className="relative">
                        <Search className="absolute left-3 top-3 h-4 w-4 text-neutral-500" />
                        <Input
                          placeholder="Search music submissions..."
                          value={submissionSearchQuery}
                          onChange={(e) => setSubmissionSearchQuery(e.target.value)}
                          className="pl-9 rounded-md bg-white dark:bg-neutral-950 border-neutral-300 dark:border-neutral-700 text-black dark:text-white h-10 text-sm"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-6">
                    <ReleaseSubmissionTracker
                      musicReleases={releases.filter((r) => {
                        const q = submissionSearchQuery.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          (r.title || "").toLowerCase().includes(q) ||
                          (r.artist_name || "").toLowerCase().includes(q)
                        );
                      })}
                      onceReleases={onceReleasesList.filter((r) => {
                        const q = submissionSearchQuery.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          (r.title || "").toLowerCase().includes(q) ||
                          (r.primary_artist || "").toLowerCase().includes(q)
                        );
                      })}
                      syncing={syncingStatuses}
                      lastSyncedAt={lastStatusSyncAt}
                      onRefreshAll={() => refreshSubmissionStatuses(true)}
                      onSyncSingle={syncSingleOnceRelease}
                      onOpenDetails={(engineRec) => {
                        setActiveEngineRelease(engineRec);
                        setEngineModalOpen(true);
                      }}
                      onPayNow={(releaseId) => navigate(`/payment?type=release&releaseId=${releaseId}`)}
                      onResumeDraft={(draftId) => navigate(`/upload-release?draftId=${encodeURIComponent(draftId)}`)}
                    />
                  </div>
                </Card>
              )}

              {activeTab === "wallet" && (
                <Card className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-md p-6 space-y-4">
                  <div className="flex items-center gap-3">
                    <Wallet className="h-6 w-6 text-black dark:text-white" />
                    <h1 className="text-2xl font-normal text-black dark:text-white">
                      Royalty Wallet & Payouts
                    </h1>
                  </div>
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    Track your streaming earnings and request payouts to MTN Mobile Money or Airtel Money.
                  </p>
                  <Button
                    type="button"
                    onClick={() => navigate("/dashboard/royalties")}
                    className="rounded-md bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200 px-6"
                  >
                    <Wallet className="h-4 w-4 mr-2" />
                    View Wallet & Request Payout
                  </Button>
                </Card>
              )}

              {activeTab === "verification" && (
                <Card className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-md p-6 space-y-4">
                  <div className="flex items-center gap-3">
                    <BadgeCheck className="h-6 w-6 text-black dark:text-white" />
                    <h1 className="text-2xl font-normal text-black dark:text-white">
                      Artist Verification
                    </h1>
                  </div>
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    Claim your Spotify and Boomplay artist profiles or apply for YouTube Official Artist Channel verification.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3 max-w-xl">
                    <Button
                      type="button"
                      onClick={() => navigate("/boomplay-claim")}
                      className="rounded-md bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                    >
                      Claim on Boomplay
                    </Button>
                    <Button
                      type="button"
                      onClick={() => navigate("/spotify-claim")}
                      variant="outline"
                      className="rounded-md border-neutral-300 dark:border-neutral-700"
                    >
                      Claim Spotify Profile
                    </Button>
                    <Button
                      type="button"
                      onClick={() => navigate("/verify")}
                      variant="outline"
                      className="rounded-md border-neutral-300 dark:border-neutral-700"
                    >
                      YouTube Verification
                    </Button>
                  </div>
                </Card>
              )}

              {activeTab === "notifications" && (
                <Card className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-md p-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-5">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-black text-white dark:bg-white dark:text-black rounded-md flex items-center justify-center shrink-0">
                        <Bell className="h-5 w-5" />
                      </div>
                      <div>
                        <h1 className="text-xl font-semibold text-black dark:text-white">
                          Artist Notifications & Alerts
                        </h1>
                        <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5">
                          Real-time status updates on release approvals, rejections, live deliveries, and submissions.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          if (user) {
                            void fetchNotifications(user.id);
                            void refreshSubmissionStatuses(true);
                          }
                        }}
                        className="rounded-md text-xs border-neutral-300 dark:border-neutral-700 h-9"
                      >
                        Refresh
                      </Button>
                      {unreadNotifCount > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={handleMarkAllNotificationsRead}
                          className="rounded-md text-xs bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200 h-9"
                        >
                          <Check className="h-4 w-4 mr-1" /> Mark All Read
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Sub-filter tabs */}
                  <div className="flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-800 py-3 overflow-x-auto">
                    <button
                      type="button"
                      onClick={() => setNotificationFilter("all")}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        notificationFilter === "all"
                          ? "bg-black text-white dark:bg-white dark:text-black"
                          : "bg-neutral-100 text-black dark:bg-neutral-900 dark:text-white hover:bg-neutral-200 dark:hover:bg-neutral-800"
                      }`}
                    >
                      All ({notifications.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotificationFilter("unread")}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        notificationFilter === "unread"
                          ? "bg-black text-white dark:bg-white dark:text-black"
                          : "bg-neutral-100 text-black dark:bg-neutral-900 dark:text-white hover:bg-neutral-200 dark:hover:bg-neutral-800"
                      }`}
                    >
                      Unread ({unreadNotifCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotificationFilter("releases")}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        notificationFilter === "releases"
                          ? "bg-black text-white dark:bg-white dark:text-black"
                          : "bg-neutral-100 text-black dark:bg-neutral-900 dark:text-white hover:bg-neutral-200 dark:hover:bg-neutral-800"
                      }`}
                    >
                      Release Updates (
                      {
                        notifications.filter(
                          (n) => n.type === "release_status" || n.type === "once_submission"
                        ).length
                      }
                      )
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotificationFilter("payments")}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        notificationFilter === "payments"
                          ? "bg-black text-white dark:bg-white dark:text-black"
                          : "bg-neutral-100 text-black dark:bg-neutral-900 dark:text-white hover:bg-neutral-200 dark:hover:bg-neutral-800"
                      }`}
                    >
                      Payments (
                      {notifications.filter((n) => n.type === "payment_confirmation").length})
                    </button>
                  </div>

                  {/* Notifications list */}
                  <div className="mt-4 space-y-3">
                    {notifications.filter((n) => {
                      if (notificationFilter === "unread") return !n.is_read;
                      if (notificationFilter === "releases")
                        return n.type === "release_status" || n.type === "once_submission";
                      if (notificationFilter === "payments")
                        return n.type === "payment_confirmation";
                      return true;
                    }).length === 0 ? (
                      <div className="text-center py-12 space-y-3">
                        <Bell className="mx-auto h-10 w-10 text-neutral-400" />
                        <p className="text-sm font-medium text-black dark:text-white">
                          No notifications found.
                        </p>
                        <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                          You will receive alerts here whenever a release is approved, rejected, or delivered to stores.
                        </p>
                      </div>
                    ) : (
                      notifications
                        .filter((n) => {
                          if (notificationFilter === "unread") return !n.is_read;
                          if (notificationFilter === "releases")
                            return n.type === "release_status" || n.type === "once_submission";
                          if (notificationFilter === "payments")
                            return n.type === "payment_confirmation";
                          return true;
                        })
                        .map((n) => {
                          const isUnread = !n.is_read;
                          const isRejection =
                            (n.title || "").toLowerCase().includes("rejected") ||
                            (n.title || "").toLowerCase().includes("attention") ||
                            (n.title || "").toLowerCase().includes("action required");
                          const isApprovalOrLive =
                            (n.title || "").toLowerCase().includes("approved") ||
                            (n.title || "").toLowerCase().includes("live");
                          const isPayment =
                            n.type === "payment_confirmation" ||
                            (n.title || "").toLowerCase().includes("payment");

                          return (
                            <div
                              key={n.id}
                              className={`p-4 border rounded-md transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                                isUnread
                                  ? "bg-neutral-50 dark:bg-neutral-900 border-black/30 dark:border-white/30"
                                  : "bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800"
                              }`}
                            >
                              <div className="flex items-start gap-3 min-w-0 flex-1">
                                <div
                                  className={`w-9 h-9 rounded-md flex items-center justify-center shrink-0 mt-0.5 ${
                                    isRejection
                                      ? "bg-red-600 text-white"
                                      : "bg-black text-white dark:bg-white dark:text-black"
                                  }`}
                                >
                                  {isRejection ? (
                                    <AlertCircle className="h-5 w-5" />
                                  ) : isApprovalOrLive ? (
                                    <CheckCircle className="h-5 w-5" />
                                  ) : isPayment ? (
                                    <Wallet className="h-5 w-5" />
                                  ) : (
                                    <Bell className="h-5 w-5" />
                                  )}
                                </div>
                                <div className="space-y-1 min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <h4 className="font-semibold text-sm text-black dark:text-white leading-tight">
                                      {n.title}
                                    </h4>
                                    {isUnread && (
                                      <span className="text-xs font-medium text-black dark:text-white">
                                        · New
                                      </span>
                                    )}
                                    <span className="text-xs text-neutral-500">
                                      {n.created_at ? formatUpdated(n.created_at) : ""}
                                    </span>
                                  </div>
                                  <p className="text-xs text-neutral-700 dark:text-neutral-300 leading-relaxed">
                                    {n.message}
                                  </p>
                                  {n.metadata?.reason && (
                                    <div className="mt-2 p-2.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-900 dark:text-red-300 text-xs rounded-md">
                                      <span className="font-semibold">Rejection Reason:</span>{" "}
                                      {String(n.metadata.reason)}
                                    </div>
                                  )}
                                  {Array.isArray(n.metadata?.storeNames) &&
                                    n.metadata.storeNames.length > 0 && (
                                      <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1">
                                        Stores: {n.metadata.storeNames.join(" · ")}
                                      </p>
                                    )}
                                  {n.metadata?.transactionId && (
                                    <p className="text-xs font-mono text-neutral-600 dark:text-neutral-400 mt-1 tabular-nums">
                                      Ref: {String(n.metadata.transactionId)} · Amount: K
                                      {String(n.metadata.amount || "")} ZMW
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0 sm:self-center">
                                {isRejection && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => {
                                      if (n.metadata?.releaseId) {
                                        navigate(
                                          `/upload-release?id=${encodeURIComponent(
                                            String(n.metadata.releaseId)
                                          )}`
                                        );
                                      } else {
                                        navigate("/upload-release");
                                      }
                                    }}
                                    className="rounded-md text-xs bg-red-600 hover:bg-red-700 text-white h-8 px-3"
                                  >
                                    Fix Release
                                  </Button>
                                )}
                                {isUnread && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleMarkNotificationRead(n.id)}
                                    className="rounded-md text-xs border-neutral-300 dark:border-neutral-700 h-8 px-3"
                                  >
                                    Mark Read
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })
                    )}
                  </div>
                </Card>
              )}
            </div>

            {/* Footer links matching Screenshot 4 */}
            <footer className="mt-16 pt-6 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-4 text-sm text-neutral-700 dark:text-neutral-300">
              <Link to="/privacy" className="hover:text-black dark:hover:text-white hover:underline">
                Privacy Policy
              </Link>
              <Link
                to="/refund-policy"
                className="hover:text-black dark:hover:text-white hover:underline"
              >
                Anti-Fraud Policy
              </Link>
              <Link to="/terms" className="hover:text-black dark:hover:text-white hover:underline">
                Terms of Use
              </Link>
            </footer>
          </main>
        </div>
      </div>

      <DistributionEngineModal
        open={engineModalOpen}
        onOpenChange={setEngineModalOpen}
        release={activeEngineRelease}
        onUpdate={() => {
          if (user) fetchUserData(user.id);
        }}
      />
    </>
  );
};

export default Dashboard;
