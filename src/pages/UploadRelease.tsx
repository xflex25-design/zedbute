import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { neon } from "@/integrations/neon/client";
import { ArtistWorkspaceLayout } from "@/components/ArtistWorkspaceLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { onceApi } from "@/services/onceApi";
import { handleCoverImageError, uploadFileToR2 } from "@/lib/r2Upload";
import { savePendingReleasePayload } from "@/lib/pendingReleaseStorage";
import { markReleasePending, submitMusicRelease } from "@/services/releaseSubmission";
import { StoreSelector } from "@/components/once/StoreSelector";
import { MetadataValidationBanner } from "@/components/once/MetadataValidationBanner";
import {
  UPLOAD_WIZARD_STEPS,
  UploadWizardStepper,
} from "@/components/upload/UploadWizardStepper";
import { FieldValidationMessage } from "@/components/upload/FieldValidationMessage";
import { getVisibleFieldIssue, validateWizardFields } from "@/lib/onceFieldValidation";
import {
  CLIENT_AUDIO_SPECS,
  CLIENT_COVER_SPECS,
  ONCE_GENRE_OPTIONS,
  ONCE_LANGUAGE_OPTIONS,
  ONCE_SUBGENRE_OPTIONS,
} from "@/lib/onceCatalog";
import {
  formatDurationMmSs,
  inspectAndValidateAudioFile,
  inspectAndValidateCoverArt,
} from "@/lib/mediaInspection";
import type {
  AudioFileInspection,
  CoverArtInspection,
  OnceDistributionReleaseRecord,
  OnceReleaseInput,
  OnceTrackInput,
  ReleaseQuoteResponse,
  ReleaseStatusResponse,
  ValidationReport,
} from "../../server/once/types";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";

interface WizardTrackState {
  id: string;
  title: string;
  titleVersion: string;
  trackType: "original" | "cover" | "public_domain";
  explicitFlag: boolean;
  songwriterName: string;
  extraWritersText: string;
  isrc: string;
  lyrics: string;
  previewStartSeconds: number;
  audioFileUrl: string;
  audioFileName: string;
  audioMetadata?: AudioFileInspection;
  uploadTarget?: "once" | "zedbute_storage";
  uploadProgress: number;
  uploading: boolean;
  uploadError?: string;
}

interface WizardFormState {
  // Step 1: Artist & Credits
  primaryArtistName: string;
  featuredArtistsText: string;
  spotifyArtistUrl: string;
  appleMusicArtistUrl: string;
  composerName: string;
  defaultSongwriterName: string;
  producerName: string;
  labelName: string;

  // Step 2: Release Information & Copyright
  title: string;
  titleVersion: string;
  releaseType: "single" | "ep" | "album";
  genre: string;
  subGenre: string;
  languageCode: string;
  description: string;
  releaseDate: string;
  hasOriginalReleaseDate: boolean;
  originalReleaseDate: string;
  clineOwner: string;
  clineYear: string;
  plineOwner: string;
  plineYear: string;

  // Step 3: Media
  coverArtFileUrl: string;
  coverArtFileName: string;
  coverArtMetadata?: CoverArtInspection;
  coverUploadTarget?: "once" | "zedbute_storage";

  // Step 4: Distribution
  distributionStoreIds: number[];
  distributionMode: "once_api" | "manual_k70";

  // Step 5: Confirmation
  rightsConfirmed: boolean;
  submissionConfirmed: boolean;
}

const LOCAL_DRAFT_STORAGE_KEY = "zedbute_upload_wizard_draft_v2";
const FREE_UPLOAD_MODE = false;

function defaultTargetDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  return d.toISOString().slice(0, 10);
}

function createEmptyTrack(index: number): WizardTrackState {
  return {
    id: `track_${index}_${Date.now()}`,
    title: "",
    titleVersion: "",
    trackType: "original",
    explicitFlag: false,
    songwriterName: "",
    extraWritersText: "",
    isrc: "",
    lyrics: "",
    previewStartSeconds: 15,
    audioFileUrl: "",
    audioFileName: "",
    uploadProgress: 0,
    uploading: false,
  };
}

function createInitialFormState(): WizardFormState {
  const year = String(new Date().getFullYear());
  return {
    primaryArtistName: "",
    featuredArtistsText: "",
    spotifyArtistUrl: "",
    appleMusicArtistUrl: "",
    composerName: "",
    defaultSongwriterName: "",
    producerName: "",
    labelName: "",
    title: "",
    titleVersion: "",
    releaseType: "single",
    genre: "Afrobeats",
    subGenre: "",
    languageCode: "en",
    description: "",
    releaseDate: defaultTargetDate(),
    hasOriginalReleaseDate: false,
    originalReleaseDate: "",
    clineOwner: "",
    clineYear: year,
    plineOwner: "",
    plineYear: year,
    coverArtFileUrl: "",
    coverArtFileName: "",
    distributionStoreIds: [1, 9, 13, 319, 321, 334, 17, 14],
    distributionMode: "manual_k70",
    rightsConfirmed: false,
    submissionConfirmed: false,
  };
}

const LANGUAGE_NAME_TO_CODE: Record<string, string> = {
  english: "en",
  bemba: "bem",
  nyanja: "ny",
  tonga: "toi",
  lozi: "loz",
  lunda: "lun",
  kaonde: "kqn",
  luvale: "lue",
};

const CODE_TO_ZEDBUTE_LANGUAGE: Record<string, string> = {
  en: "English",
  bem: "Bemba",
  ny: "Nyanja",
  toi: "Tonga",
  loz: "Lozi",
  lun: "Lunda",
  kqn: "Kaonde",
  lue: "Luvale",
};

function fieldToStep(field: string): number {
  if (
    field.includes("primary_artist") ||
    field.includes("contributors") ||
    field.includes("writers") ||
    field.includes("label")
  ) {
    return 1;
  }
  if (
    field.includes("cover_art") ||
    field.includes("audio_file_url")
  ) {
    return 3;
  }
  if (field.includes("distribution_store_ids")) {
    return 4;
  }
  return 2;
}

export default function UploadRelease() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();

  const [user, setUser] = useState<any>(null);
  const [authChecked, setAuthChecked] = useState(false);

  // Edit mode (existing music_releases record via ?id=...)
  const [isEditMode, setIsEditMode] = useState(false);
  const [editingReleaseId, setEditingReleaseId] = useState<string | null>(null);
  const [existingRelease, setExistingRelease] = useState<any>(null);
  const [isLoadingRelease, setIsLoadingRelease] = useState(false);

  // Wizard state
  const [currentStep, setCurrentStep] = useState(1);
  const [form, setForm] = useState<WizardFormState>(createInitialFormState);
  const [tracks, setTracks] = useState<WizardTrackState[]>([createEmptyTrack(1)]);
  const [localDraftId, setLocalDraftId] = useState<string | undefined>(undefined);
  const [onceDraftId, setOnceDraftId] = useState<string | undefined>(undefined);
  const [unfinishedDrafts, setUnfinishedDrafts] = useState<OnceDistributionReleaseRecord[]>([]);

  // Auto-save state
  const [autoSaveStatus, setAutoSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const autoSaveTimerRef = useRef<number | null>(null);
  const hasHydratedRef = useRef(false);

  // Cover upload state
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const localCoverBlobRef = useRef<string | null>(null);
  const [coverValidating, setCoverValidating] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const [coverUploadProgress, setCoverUploadProgress] = useState(0);
  const [coverError, setCoverError] = useState<string | null>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (localCoverBlobRef.current) {
        URL.revokeObjectURL(localCoverBlobRef.current);
      }
      if (audioInstanceRef.current) {
        audioInstanceRef.current.pause();
      }
    };
  }, []);

  // Audio playback preview state & form helpers (Inspired by reference layout)
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const [playbackProgress, setPlaybackProgress] = useState(0);
  const [playbackCurrentTime, setPlaybackCurrentTime] = useState("00:00");
  const audioInstanceRef = useRef<HTMLAudioElement | null>(null);
  const [expandedTrackIds, setExpandedTrackIds] = useState<Record<string, boolean>>({});
  const [autoSyncCopyright, setAutoSyncCopyright] = useState(true);
  const [autoAssignCatalog, setAutoAssignCatalog] = useState(true);
  const [isVersionOfRelease, setIsVersionOfRelease] = useState(false);

  const toggleTrackExpand = (id: string) => {
    setExpandedTrackIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleAudioPlayback = (trackId: string, url: string) => {
    if (!url) return;
    if (audioInstanceRef.current) {
      audioInstanceRef.current.pause();
      if (playingTrackId === trackId) {
        setPlayingTrackId(null);
        return;
      }
    }
    const audio = new Audio(url);
    audioInstanceRef.current = audio;
    audio.ontimeupdate = () => {
      if (audio.duration) {
        setPlaybackProgress((audio.currentTime / audio.duration) * 100);
        setPlaybackCurrentTime(formatDurationMmSs(audio.currentTime));
      }
    };
    audio.onended = () => {
      setPlayingTrackId(null);
      setPlaybackProgress(0);
      setPlaybackCurrentTime("00:00");
    };
    audio.play().catch(() => {});
    setPlayingTrackId(trackId);
  };

  // Validation, Quote, Submission & Status tracking
  const [manualPriceZmw, setManualPriceZmw] = useState(50);
  const [metadataRules, setMetadataRules] = useState<{
    markdown: string;
    source?: "live" | "cached_spec";
  } | null>(null);
  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
  const [stepAttempted, setStepAttempted] = useState<Record<number, boolean>>({});
  const [validatingReport, setValidatingReport] = useState(false);
  const [validationReport, setValidationReport] = useState<ValidationReport | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteData, setQuoteData] = useState<(ReleaseQuoteResponse & { accountCredits?: number | null }) | null>(null);
  const [quoteNotice, setQuoteNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<{
    onceReleaseId?: string;
    zedbuteRecordId?: string;
    status: string;
    upc?: string;
    liveStatus?: ReleaseStatusResponse | null;
  } | null>(null);
  const [syncingStatus, setSyncingStatus] = useState(false);

  const markTouched = useCallback((fieldKey: string) => {
    setTouchedFields((prev) => (prev[fieldKey] ? prev : { ...prev, [fieldKey]: true }));
  }, []);

  const fieldValidation = useMemo(
    () =>
      validateWizardFields(form, tracks, {
        rulesMarkdown: metadataRules?.markdown,
        isEditMode,
      }),
    [form, tracks, metadataRules?.markdown, isEditMode]
  );

  const getFieldIssue = useCallback(
    (fieldKey: string, stepNumber: number) =>
      getVisibleFieldIssue(fieldValidation, fieldKey, touchedFields, stepAttempted, stepNumber),
    [fieldValidation, touchedFields, stepAttempted]
  );

  const fieldInputClass = useCallback(
    (fieldKey: string, stepNumber: number, baseClass = "") => {
      const issue = getFieldIssue(fieldKey, stepNumber);
      if (issue?.severity === "error") {
        return `${baseClass} border-destructive focus-visible:ring-destructive`.trim();
      }
      if (issue?.severity === "warning") {
        return `${baseClass} border-foreground/50 focus-visible:ring-foreground`.trim();
      }
      return baseClass;
    },
    [getFieldIssue]
  );

  // -------------------------------------------------------------
  // Authentication & Initial Data Load
  // -------------------------------------------------------------
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const { data } = await neon.auth.getUser();
        if (!mounted) return;
        const authUser = data?.user ?? null;
        setUser(authUser);
        setAuthChecked(true);

        if (authUser) {
          // Load unfinished drafts
          onceApi
            .listDrafts()
            .then((list) => {
              if (mounted) setUnfinishedDrafts(list || []);
            })
            .catch(() => {});
        }
      } catch {
        if (!mounted) return;
        setUser(null);
        setAuthChecked(true);
      }

      // Load dynamic K24 manual pricing from engine settings
      onceApi
        .getAdminSettings()
        .then((s) => {
          if (mounted && s?.single_upload_price_zmw) {
            setManualPriceZmw(Number(s.single_upload_price_zmw));
          }
        })
        .catch(() => {});

      // Fetch live ONCE metadata rules for real-time field validation
      onceApi
        .getMetadataRules()
        .then((rules) => {
          if (mounted && rules?.markdown) {
            setMetadataRules({ markdown: rules.markdown, source: rules.source });
          }
        })
        .catch(() => {});
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // -------------------------------------------------------------
  // Hydrate from ?id= (edit existing release), ?draftId=, or localStorage
  // -------------------------------------------------------------
  const hydrateFromDraftRecord = useCallback((record: OnceDistributionReleaseRecord) => {
    const meta = (record.metadata || {}) as {
      wizardState?: { form?: Partial<WizardFormState>; tracks?: WizardTrackState[] };
      release?: Partial<OnceReleaseInput>;
      tracks?: Array<Partial<OnceTrackInput>>;
    };

    if (meta.wizardState?.form) {
      setForm((prev) => ({ ...prev, ...meta.wizardState!.form, distributionMode: "manual_k70" }));
      if (meta.wizardState.form.coverArtFileUrl) {
        setCoverPreview(meta.wizardState.form.coverArtFileUrl);
      }
    } else if (meta.release) {
      const r = meta.release;
      setForm((prev) => ({
        ...prev,
        primaryArtistName: r.primary_artist_name || record.primary_artist || "",
        title: r.title || record.title || "",
        titleVersion: r.title_version || "",
        releaseType: (r.type as "single" | "ep" | "album") || (record.release_type as "single" | "ep" | "album") || "single",
        genre: r.genre || prev.genre,
        subGenre: r.sub_genre || "",
        languageCode: r.audio_language || "en",
        description: r.description || "",
        releaseDate: r.release_date || prev.releaseDate,
        originalReleaseDate: r.original_release_date || "",
        hasOriginalReleaseDate: Boolean(r.original_release_date),
        labelName: r.label || "",
        clineOwner: r.cline_owner || "",
        clineYear: r.cline_year || prev.clineYear,
        plineOwner: r.pline_owner || "",
        plineYear: r.pline_year || prev.plineYear,
        coverArtFileUrl: r.cover_art_file_url || record.cover_art_url || "",
        distributionStoreIds:
          Array.isArray(r.distribution_store_ids)
            ? r.distribution_store_ids
            : record.distribution_store_ids?.length
              ? record.distribution_store_ids
              : prev.distributionStoreIds,
      }));
      if (r.cover_art_file_url || record.cover_art_url) {
        setCoverPreview(r.cover_art_file_url || record.cover_art_url || null);
      }
    }

    if (meta.wizardState?.tracks && meta.wizardState.tracks.length > 0) {
      setTracks(meta.wizardState.tracks.map((t) => ({ ...t, uploading: false })));
    } else if (meta.tracks && meta.tracks.length > 0) {
      setTracks(
        meta.tracks.map((t, idx) => ({
          id: `draft_track_${idx}`,
          title: t.title || "",
          titleVersion: t.title_version || "",
          trackType: t.track_type || "original",
          explicitFlag: Boolean(t.explicit_flag),
          songwriterName: t.writers?.[0]?.name || "",
          extraWritersText: t.writers?.slice(1).map((w) => w.name).join(", ") || "",
          isrc: t.isrc || "",
          lyrics: t.lyrics || "",
          previewStartSeconds: t.preview_start_seconds ?? 15,
          audioFileUrl: t.audio_file_url || "",
          audioFileName: t.audio_metadata?.fileName || (t.audio_file_url ? "Uploaded Audio" : ""),
          audioMetadata: t.audio_metadata,
          uploadProgress: t.audio_file_url ? 100 : 0,
          uploading: false,
        }))
      );
    }

    setLocalDraftId(record.id);
    if (record.once_draft_id) setOnceDraftId(record.once_draft_id);
    setCurrentStep(Math.min(5, Math.max(1, record.current_step || 1)));
    hasHydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!authChecked) return;

    const releaseId = searchParams.get("id");
    const draftId = searchParams.get("draftId");

    if (releaseId) {
      if (!user) {
        navigate(`/auth?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        return;
      }
      setIsEditMode(true);
      setEditingReleaseId(releaseId);
      setIsLoadingRelease(true);
      (async () => {
        let foundData: any = null;
        const { data, error } = await neon
          .from("music_releases")
          .select("*")
          .eq("id", releaseId)
          .eq("user_id", user.id)
          .single();

        if (!error && data) {
          foundData = data;
        } else {
          try {
            const onceRecord = await onceApi.getRelease(releaseId).catch(() => null) || await onceApi.getDraft(releaseId).catch(() => null);
            if (onceRecord) {
              hydrateFromDraftRecord(onceRecord);
              setIsLoadingRelease(false);
              hasHydratedRef.current = true;
              return;
            }
          } catch {
            // ignore
          }
        }

        if (!foundData) {
          toast({
            title: "Release not found",
            description: "We could not load this release for editing.",
            variant: "destructive",
          });
          navigate("/dashboard");
          return;
        }

        setExistingRelease(foundData);
        const firstLang = Array.isArray(foundData.language) && foundData.language[0]
          ? LANGUAGE_NAME_TO_CODE[String(foundData.language[0]).toLowerCase()] || "en"
          : "en";
        const yr = String(new Date().getFullYear());

        setForm((prev) => ({
          ...prev,
          title: foundData.title || "",
          primaryArtistName: foundData.artist_name || "",
          producerName: foundData.producer_name || "",
          defaultSongwriterName: foundData.legal_name || "",
          composerName: foundData.legal_name || "",
          clineOwner: foundData.legal_name || foundData.artist_name || "",
          plineOwner: foundData.legal_name || foundData.artist_name || "",
          clineYear: yr,
          plineYear: yr,
          releaseType: (foundData.release_type as "single" | "ep" | "album") || "single",
          genre: foundData.genre || "Afrobeats",
          languageCode: firstLang,
          releaseDate: foundData.release_date || prev.releaseDate,
          coverArtFileUrl: foundData.cover_art_url || "",
          coverArtFileName: foundData.cover_art_url ? "Existing Cover Art" : "",
          rightsConfirmed: Boolean(foundData.rights_confirmed),
          distributionMode: "manual_k70",
        }));
        setCoverPreview(foundData.cover_art_url || null);

        if (foundData.release_type && foundData.release_type !== "single") {
          const { data: trackRows } = await neon
            .from("release_tracks")
            .select("*")
            .eq("release_id", releaseId)
            .order("track_number");
          if (trackRows && trackRows.length > 0) {
            setTracks(
              trackRows.map((tr: any, i: number) => ({
                ...createEmptyTrack(i + 1),
                id: tr.id,
                title: tr.title || "",
                audioFileUrl: tr.audio_url || "",
                audioFileName: tr.audio_url ? "Uploaded Audio" : "",
                songwriterName: foundData.legal_name || "",
                uploadProgress: tr.audio_url ? 100 : 0,
              }))
            );
          }
        } else {
          setTracks([
            {
              ...createEmptyTrack(1),
              title: foundData.title || "",
              audioFileUrl: foundData.audio_url || "",
              audioFileName: foundData.audio_url ? "Uploaded Audio" : "",
              songwriterName: foundData.legal_name || "",
              uploadProgress: foundData.audio_url ? 100 : 0,
            },
          ]);
        }

        setIsLoadingRelease(false);
        hasHydratedRef.current = true;
      })();
      return;
    }

    if (draftId) {
      if (!user) {
        navigate(`/auth?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        return;
      }
      setIsLoadingRelease(true);
      onceApi
        .getDraft(draftId)
        .then((record) => {
          hydrateFromDraftRecord(record);
          toast({ title: "Draft loaded", description: `Resumed "${record.title}"` });
        })
        .catch(() => {
          toast({ title: "Draft unavailable", description: "Starting a new release.", variant: "destructive" });
          hasHydratedRef.current = true;
        })
        .finally(() => setIsLoadingRelease(false));
      return;
    }

    // Check localStorage backup for uninterrupted progress
    try {
      const savedRaw = localStorage.getItem(LOCAL_DRAFT_STORAGE_KEY);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw);
        if ((!user || parsed?.userId === user.id || parsed?.userId === "guest" || !parsed?.userId) && parsed?.form) {
          setForm((prev) => ({ ...prev, ...parsed.form, distributionMode: "manual_k70" }));
          if (parsed.form.coverArtFileUrl) setCoverPreview(parsed.form.coverArtFileUrl);
          if (Array.isArray(parsed.tracks) && parsed.tracks.length > 0) {
            setTracks(parsed.tracks.map((t: WizardTrackState) => ({ ...t, uploading: false })));
          }
          if (parsed.localDraftId) setLocalDraftId(parsed.localDraftId);
          if (parsed.onceDraftId) setOnceDraftId(parsed.onceDraftId);
          if (parsed.currentStep) setCurrentStep(parsed.currentStep);
        }
      }
    } catch {
      // ignore corrupted local storage
    }
    hasHydratedRef.current = true;
  }, [authChecked, user, searchParams, navigate, toast, hydrateFromDraftRecord]);

  // -------------------------------------------------------------
  // Build Official ONCE Payload From Wizard State
  // -------------------------------------------------------------
  const buildOncePayload = useCallback((): {
    release: OnceReleaseInput;
    tracks: OnceTrackInput[];
  } => {
    const featuredNames = form.featuredArtistsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const releaseContributors: Array<{ name: string; role: string }> = [];
    if (form.producerName.trim()) {
      releaseContributors.push({ name: form.producerName.trim(), role: "Producer" });
    }
    if (form.composerName.trim()) {
      releaseContributors.push({ name: form.composerName.trim(), role: "Composer" });
    }
    for (const fName of featuredNames) {
      releaseContributors.push({ name: fName, role: "Featuring" });
    }

    const release: OnceReleaseInput = {
      title: form.title.trim(),
      ...(form.titleVersion.trim() ? { title_version: form.titleVersion.trim() } : {}),
      primary_artist_name: form.primaryArtistName.trim(),
      primary_artists: form.primaryArtistName.trim()
        ? [
            {
              name: form.primaryArtistName.trim(),
              ...(form.spotifyArtistUrl.trim() ? { spotify_artist_url: form.spotifyArtistUrl.trim() } : {}),
              ...(form.appleMusicArtistUrl.trim() ? { apple_music_artist_url: form.appleMusicArtistUrl.trim() } : {}),
            },
          ]
        : [],
      ...(featuredNames.length > 0 ? { featured_artist_names: featuredNames } : {}),
      type: form.releaseType,
      ...(form.description.trim() ? { description: form.description.trim() } : {}),
      genre: form.genre,
      ...(form.subGenre ? { sub_genre: form.subGenre } : {}),
      release_date: form.releaseDate,
      ...(form.hasOriginalReleaseDate && form.originalReleaseDate
        ? { original_release_date: form.originalReleaseDate }
        : {}),
      ...(form.labelName.trim() ? { label: form.labelName.trim() } : {}),
      audio_language: form.languageCode,
      metadata_language: form.languageCode === "zxx" ? "en" : form.languageCode,
      distribution_store_ids:
        form.distributionStoreIds && form.distributionStoreIds.length > 0
          ? form.distributionStoreIds
          : [],
      cline_owner: form.clineOwner.trim(),
      cline_year: form.clineYear.trim(),
      pline_owner: form.plineOwner.trim(),
      pline_year: form.plineYear.trim(),
      cover_art_file_url: form.coverArtFileUrl,
      ...(form.coverArtMetadata ? { cover_art_metadata: form.coverArtMetadata } : {}),
      contributors: releaseContributors,
    };

    const preparedTracks: OnceTrackInput[] = tracks.map((t, idx) => {
      const trackTitle =
        form.releaseType === "single" && idx === 0
          ? form.title.trim()
          : t.title.trim();

      const writerNames = [
        t.songwriterName.trim() || form.defaultSongwriterName.trim(),
        ...t.extraWritersText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ].filter(Boolean);

      return {
        title: trackTitle,
        ...(t.titleVersion.trim() ? { title_version: t.titleVersion.trim() } : {}),
        primary_artist_name: form.primaryArtistName.trim(),
        ...(featuredNames.length > 0 ? { featured_artist_names: featuredNames } : {}),
        audio_file_url: t.audioFileUrl,
        explicit_flag: Boolean(t.explicitFlag),
        is_instrumental: form.languageCode === "zxx",
        track_type: t.trackType || "original",
        ...(t.isrc.trim() ? { isrc: t.isrc.trim() } : {}),
        genre: form.genre,
        language: form.languageCode,
        ...(t.lyrics.trim() ? { lyrics: t.lyrics.trim() } : {}),
        preview_start_seconds: Number.isFinite(t.previewStartSeconds) ? t.previewStartSeconds : 15,
        cline_owner: form.clineOwner.trim(),
        cline_year: form.clineYear.trim(),
        pline_owner: form.plineOwner.trim(),
        pline_year: form.plineYear.trim(),
        writers: writerNames.map((name) => ({ name })),
        contributors: releaseContributors,
        ...(t.audioMetadata ? { audio_metadata: t.audioMetadata } : {}),
      };
    });

    return { release, tracks: preparedTracks };
  }, [form, tracks]);

  // -------------------------------------------------------------
  // Auto-Save Draft (LocalStorage so work is kept before payment)
  // -------------------------------------------------------------
  const saveDraftNow = useCallback(
    async (silent = true) => {
      if (isEditMode || submittedResult) return;

      setAutoSaveStatus("saving");
      try {
        localStorage.setItem(
          LOCAL_DRAFT_STORAGE_KEY,
          JSON.stringify({
            userId: user?.id || "guest",
            localDraftId,
            onceDraftId,
            currentStep,
            form,
            tracks: tracks.map((t) => ({ ...t, uploading: false })),
          })
        );
        setAutoSaveStatus("saved");
        if (!silent) {
          toast({ title: "Draft saved", description: "You can safely leave and resume anytime." });
        }
      } catch {
        setAutoSaveStatus("error");
      }
    },
    [user, isEditMode, submittedResult, localDraftId, onceDraftId, currentStep, form, tracks, toast]
  );

  useEffect(() => {
    if (!hasHydratedRef.current || !user || isEditMode || submittedResult) return;
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => {
      void saveDraftNow(true);
    }, 1800);
    return () => {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    };
  }, [form, tracks, currentStep, user, isEditMode, submittedResult, saveDraftNow]);

  // -------------------------------------------------------------
  // Release Type & Track Sync Helpers
  // -------------------------------------------------------------
  const handleReleaseTypeChange = (nextType: "single" | "ep" | "album") => {
    setForm((prev) => ({ ...prev, releaseType: nextType }));
    if (nextType === "single") {
      setTracks((prev) => [
        {
          ...(prev[0] || createEmptyTrack(1)),
          title: form.title,
        },
      ]);
    } else if (nextType === "ep" && tracks.length < 4) {
      setTracks((prev) => {
        const next = [...prev];
        while (next.length < 4) next.push(createEmptyTrack(next.length + 1));
        return next;
      });
    } else if (nextType === "album" && tracks.length < 7) {
      setTracks((prev) => {
        const next = [...prev];
        while (next.length < 7) next.push(createEmptyTrack(next.length + 1));
        return next;
      });
    }
  };

  // -------------------------------------------------------------
  // Cover Art Selection & Verified Upload
  // -------------------------------------------------------------
  const handleCoverFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!user) {
      toast({
        title: "Sign in required",
        description: "Please sign in or create an account to upload your artwork and music tracks.",
      });
      navigate(`/auth?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }
    setCoverError(null);
    setCoverValidating(true);

    const check = await inspectAndValidateCoverArt(file, form.distributionMode);
    setCoverValidating(false);

    if (!check.valid || !check.metadata) {
      const msg = check.errors.join(" ");
      setCoverError(msg);
      toast({ title: "Cover art rejected", description: msg, variant: "destructive" });
      e.target.value = "";
      return;
    }

    if (check.warnings.length > 0) {
      toast({ title: "Artwork note", description: check.warnings[0] });
    }

    if (localCoverBlobRef.current) {
      URL.revokeObjectURL(localCoverBlobRef.current);
    }
    const previewUrl = URL.createObjectURL(file);
    localCoverBlobRef.current = previewUrl;
    setCoverPreview(previewUrl);
    setCoverUploading(true);
    setCoverUploadProgress(8);

    try {
      const uploaded = await uploadFileToR2(
        {
          folder: "cover-art",
          file,
          contentType: file.type || undefined,
        },
        (pct) => setCoverUploadProgress(pct)
      );

      setForm((prev) => ({
        ...prev,
        coverArtFileUrl: uploaded.publicUrl,
        coverArtFileName: file.name,
        coverArtMetadata: check.metadata,
        coverUploadTarget: "zedbute_storage",
      }));
      toast({
        title: "Cover art verified",
        description: `${check.metadata.width}×${check.metadata.height}px artwork uploaded.`,
      });
    } catch (err: any) {
      const errMsg = err?.message || "Cover art upload failed";
      setCoverError(errMsg);
      toast({ title: "Upload failed", description: errMsg, variant: "destructive" });
    } finally {
      setCoverUploading(false);
    }
  };

  // -------------------------------------------------------------
  // Track Audio Selection, Inspection & Chunked Verified Upload
  // -------------------------------------------------------------
  const handleTrackAudioSelect = async (trackIdx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!user) {
      toast({
        title: "Sign in required",
        description: "Please sign in or create an account to upload your track audio.",
      });
      navigate(`/auth?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }

    setTracks((prev) =>
      prev.map((t, i) => (i === trackIdx ? { ...t, uploadError: undefined, uploading: true, uploadProgress: 5 } : t))
    );

    const check = await inspectAndValidateAudioFile(file);
    if (!check.valid || !check.metadata) {
      const msg = check.errors.join(" ");
      setTracks((prev) =>
        prev.map((t, i) =>
          i === trackIdx ? { ...t, uploading: false, uploadProgress: 0, uploadError: msg } : t
        )
      );
      toast({ title: `Track ${trackIdx + 1} rejected`, description: msg, variant: "destructive" });
      e.target.value = "";
      return;
    }

    if (check.warnings.length > 0) {
      toast({ title: `Track ${trackIdx + 1} audio tip`, description: check.warnings[0] });
    }

    try {
      const uploaded = await uploadFileToR2(
        {
          folder: "audio-files",
          file,
          contentType: file.type || undefined,
        },
        (pct) => {
          setTracks((prev) =>
            prev.map((t, i) => (i === trackIdx ? { ...t, uploadProgress: pct } : t))
          );
        }
      );

      setTracks((prev) =>
        prev.map((t, i) =>
          i === trackIdx
            ? {
                ...t,
                audioFileUrl: uploaded.publicUrl,
                audioFileName: file.name,
                audioMetadata: check.metadata,
                uploadTarget: "zedbute_storage",
                uploadProgress: 100,
                uploading: false,
                uploadError: undefined,
              }
            : t
        )
      );
      toast({
        title: `Track ${trackIdx + 1} audio verified`,
        description: `${check.metadata.format} uploaded cleanly.`,
      });
    } catch (err: any) {
      const errMsg = err?.message || "Audio upload failed";
      setTracks((prev) =>
        prev.map((t, i) =>
          i === trackIdx ? { ...t, uploading: false, uploadProgress: 0, uploadError: errMsg } : t
        )
      );
      toast({ title: "Audio upload failed", description: errMsg, variant: "destructive" });
    }
  };

  // -------------------------------------------------------------
  // Step 5: Validation & Quote Runner
  // -------------------------------------------------------------
  const runValidationAndQuote = useCallback(async () => {
    setValidatingReport(true);
    setQuoteNotice(null);
    setQuoteData(null);
    try {
      const { release, tracks: preparedTracks } = buildOncePayload();
      const report = await onceApi.validateRelease({
        release,
        tracks: preparedTracks,
        distributionMode: "manual_k70",
      });
      setValidationReport(report);
    } catch (err: any) {
      toast({
        title: "Validation failed",
        description: err?.message || "Could not verify release rules.",
        variant: "destructive",
      });
    } finally {
      setValidatingReport(false);
    }
  }, [buildOncePayload, toast]);

  useEffect(() => {
    if (currentStep === 5 && !isEditMode) {
      void runValidationAndQuote();
    }
  }, [currentStep, isEditMode]);

  // -------------------------------------------------------------
  // Step Completion Tracking & Navigation Guards
  // -------------------------------------------------------------
  const completedSteps: number[] = [];
  if (!fieldValidation.hasErrorsOnStep(1)) {
    completedSteps.push(1);
  }
  if (!fieldValidation.hasErrorsOnStep(2)) {
    completedSteps.push(2);
  }
  if (!fieldValidation.hasErrorsOnStep(3) && !coverUploading && tracks.every((t) => !t.uploading)) {
    completedSteps.push(3);
  }
  if (!fieldValidation.hasErrorsOnStep(4)) {
    completedSteps.push(4);
  }
  if (validationReport?.valid && form.rightsConfirmed && (isEditMode || form.submissionConfirmed)) {
    completedSteps.push(5);
  }

  const handleNextStep = () => {
    if (currentStep === 3 && (coverUploading || tracks.some((t) => t.uploading))) {
      toast({
        title: "Upload in progress",
        description: "Wait for your cover art and audio uploads to finish verifying before continuing.",
        variant: "destructive",
      });
      return;
    }

    setStepAttempted((prev) => ({ ...prev, [currentStep]: true }));

    if (fieldValidation.hasErrorsOnStep(currentStep)) {
      const firstStepIssue = fieldValidation.stepFirstErrors[currentStep];
      toast({
        title: "Fix highlighted fields",
        description:
          firstStepIssue?.message ||
          "Please resolve the highlighted metadata errors on this step before continuing.",
        variant: "destructive",
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    setCurrentStep((s) => Math.min(5, s + 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // -------------------------------------------------------------
  // Final Submission Handlers (Automated vs Zedbute Standard K24 vs Edit Mode)
  // -------------------------------------------------------------
  const handleFinalSubmit = async () => {
    if (!user) {
      toast({
        title: "Account required",
        description: "Please sign in or create an account to finalize and submit your release.",
      });
      navigate(`/auth?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }

    if (coverUploading || tracks.some((t) => t.uploading)) {
      toast({ title: "Uploads still finishing", description: "Please wait until all uploads complete.", variant: "destructive" });
      return;
    }

    if (!form.rightsConfirmed) {
      toast({
        title: "Rights confirmation required",
        description: "Please confirm you own or control the distribution rights for this music.",
        variant: "destructive",
      });
      return;
    }

    setSubmitting(true);
    try {
      const { release, tracks: preparedTracks } = buildOncePayload();

      // Re-run validation before any submission
      const report = await onceApi.validateRelease({
        release,
        tracks: preparedTracks,
        distributionMode: form.distributionMode,
      });
      setValidationReport(report);

      if (!report.valid) {
        toast({
          title: "Fix required issues first",
          description: report.errors[0]?.message || "Incomplete metadata cannot be submitted.",
          variant: "destructive",
        });
        setSubmitting(false);
        return;
      }

      // Edit Mode for existing music_releases record
      if (isEditMode && editingReleaseId) {
        const languageLabels = [CODE_TO_ZEDBUTE_LANGUAGE[form.languageCode] || "English"];
        await submitMusicRelease({
          releaseId: editingReleaseId,
          title: form.title.trim(),
          artistName: form.primaryArtistName.trim(),
          producerName: form.producerName.trim(),
          legalName: form.defaultSongwriterName.trim(),
          language: languageLabels,
          releaseType: form.releaseType,
          genre: form.genre,
          releaseDate: form.releaseDate,
          coverArtUrl: form.coverArtFileUrl || existingRelease?.cover_art_url,
          audioUrl: tracks[0]?.audioFileUrl || existingRelease?.audio_url,
          rightsConfirmed: form.rightsConfirmed,
          tracks:
            form.releaseType !== "single"
              ? tracks.map((tr) => ({
                  id: tr.id,
                  title: tr.title.trim(),
                  audioUrl: tr.audioFileUrl,
                  durationSeconds: tr.audioMetadata?.durationSeconds
                    ? Math.round(tr.audioMetadata.durationSeconds)
                    : null,
                }))
              : undefined,
        });

        toast({ title: "Release updated", description: "Your release changes have been saved." });
        navigate("/dashboard");
        return;
      }

      if (!form.submissionConfirmed) {
        toast({
          title: "Confirmation needed",
          description: "Please check the final confirmation box before submitting.",
          variant: "destructive",
        });
        setSubmitting(false);
        return;
      }

      const languageLabels = [CODE_TO_ZEDBUTE_LANGUAGE[form.languageCode] || "English"];

      if (FREE_UPLOAD_MODE) {
        const created = await submitMusicRelease({
          title: form.title.trim(),
          artistName: form.primaryArtistName.trim(),
          producerName: form.producerName.trim() || undefined,
          legalName: form.defaultSongwriterName.trim() || undefined,
          language: languageLabels,
          releaseType: form.releaseType,
          genre: form.genre,
          releaseDate: form.releaseDate,
          coverArtUrl: form.coverArtFileUrl,
          audioUrl: form.releaseType === "single" ? tracks[0]?.audioFileUrl : undefined,
          rightsConfirmed: true,
          tracks:
            form.releaseType !== "single"
              ? tracks.map((tr) => ({
                  title: tr.title.trim(),
                  audioUrl: tr.audioFileUrl,
                  durationSeconds: tr.audioMetadata?.durationSeconds
                    ? Math.round(tr.audioMetadata.durationSeconds)
                    : null,
                }))
              : undefined,
        });

        await markReleasePending(created.id);
        try {
          localStorage.removeItem(LOCAL_DRAFT_STORAGE_KEY);
        } catch {
          // ignore storage errors
        }

        await onceApi
          .createNotification({
            title: `Release Submitted: ${form.title.trim()}`,
            message:
              "Your release has been submitted for free and is now pending review. Distribution will be completed within 2 weeks.",
            type: "release_submitted",
            metadata: { releaseId: created.id, releaseType: form.releaseType, freeUpload: true },
          })
          .catch(() => {});

        toast({
          title: "Release submitted!",
          description: "Your music is now pending review and will be distributed within 2 weeks.",
        });
        navigate("/release-success?free=1");
        return;
      }

      // Stage release payload locally; once payment succeeds on /payment, it is stored & submitted to Neon DB
      const paymentType =
        form.releaseType === "ep" ? "ep" : form.releaseType === "album" ? "album" : "release";
      const amount =
        form.releaseType === "ep" ? 200 : form.releaseType === "album" ? 500 : manualPriceZmw;

      const pendingId = savePendingReleasePayload(
        {
          title: form.title.trim(),
          artistName: form.primaryArtistName.trim(),
          producerName: form.producerName.trim(),
          legalName: form.defaultSongwriterName.trim(),
          language: languageLabels,
          releaseType: form.releaseType,
          genre: form.genre,
          releaseDate: form.releaseDate,
          coverArtUrl: form.coverArtFileUrl,
          audioUrl: form.releaseType === "single" ? tracks[0]?.audioFileUrl : undefined,
          rightsConfirmed: true,
          tracks:
            form.releaseType !== "single"
              ? tracks.map((tr) => ({
                  title: tr.title.trim(),
                  audioUrl: tr.audioFileUrl,
                  durationSeconds: tr.audioMetadata?.durationSeconds
                    ? Math.round(tr.audioMetadata.durationSeconds)
                    : null,
                }))
              : undefined,
        },
        { clearDraftKey: LOCAL_DRAFT_STORAGE_KEY }
      );

      toast({
        title: "Ready for checkout",
        description: "Complete payment to store and submit your release.",
      });
      navigate(`/payment?type=${paymentType}&pendingId=${encodeURIComponent(pendingId)}&amount=${amount}`);
    } catch (err: any) {
      toast({
        title: "Submission failed",
        description: err?.message || "Could not submit your release.",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncSubmittedStatus = async () => {
    if (!submittedResult?.onceReleaseId) return;
    setSyncingStatus(true);
    try {
      const liveStatus = await onceApi.getReleaseStatus(submittedResult.onceReleaseId);
      setSubmittedResult((prev) =>
        prev
          ? {
              ...prev,
              status: liveStatus.aggregateStatus || prev.status,
              liveStatus,
            }
          : prev
      );
      toast({ title: "Status synced", description: `Current status: ${liveStatus.aggregateStatus}` });
    } catch (err: any) {
      toast({ title: "Status sync error", description: err?.message, variant: "destructive" });
    } finally {
      setSyncingStatus(false);
    }
  };

  const copyCopyrightOwnerFromArtist = () => {
    const owner = form.labelName.trim() || form.defaultSongwriterName.trim() || form.primaryArtistName.trim();
    if (!owner) return;
    setForm((prev) => ({
      ...prev,
      clineOwner: prev.clineOwner || owner,
      plineOwner: prev.plineOwner || owner,
    }));
  };

  if (!authChecked || isLoadingRelease) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-neutral-950 text-black dark:text-white">
        <Loader2 className="h-8 w-8 animate-spin text-black dark:text-white" />
      </div>
    );
  }

  const activeStepMeta =
    UPLOAD_WIZARD_STEPS.find((s) => s.id === currentStep) || UPLOAD_WIZARD_STEPS[0];

  return (
    <ArtistWorkspaceLayout
      activeRoute="new-release"
      breadcrumb={isEditMode ? "Music > Edit release" : "Music > New release"}
      maxWidthClass="max-w-2xl"
    >
      {submittedResult ? (
          <Card className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
            <CardContent className="p-6 sm:p-8 space-y-6">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-foreground shrink-0" />
                    <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">
                      Release submitted
                    </h1>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Your release "{form.title}" is now tracked inside Zedbute.
                  </p>
                </div>
                <Badge variant="secondary" className="capitalize">
                  {submittedResult.status}
                </Badge>
              </div>

              <Separator />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Distribution ID</p>
                  <p className="font-mono font-medium text-foreground break-all">
                    {submittedResult.onceReleaseId}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Approval & Store Status</p>
                  <p className="font-medium capitalize">{submittedResult.status}</p>
                </div>
                {submittedResult.upc && (
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">UPC Barcode</p>
                    <p className="font-mono">{submittedResult.upc}</p>
                  </div>
                )}
              </div>

              {submittedResult.liveStatus?.storeStatuses && submittedResult.liveStatus.storeStatuses.length > 0 && (
                <>
                  <Separator />
                  <div className="space-y-3">
                    <p className="text-xs font-medium text-muted-foreground">
                      Store Delivery Updates
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {submittedResult.liveStatus.storeStatuses.map((s) => (
                        <div
                          key={s.storeId}
                          className="px-3 py-2.5 rounded-md border border-border flex items-center justify-between text-xs"
                        >
                          <span className="font-medium">{s.storeName}</span>
                          <span className="text-muted-foreground">{s.statusText}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <Separator />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSyncSubmittedStatus}
                  disabled={syncingStatus}
                >
                  <RefreshCw className={`h-4 w-4 ${syncingStatus ? "animate-spin" : ""}`} />
                  Refresh status
                </Button>
                <Button type="button" onClick={() => navigate("/dashboard")}>
                  Go to dashboard
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          <div className="max-w-xl mx-auto">
            {/* Top Bar + Stepper matching reference screenshots */}
            <div className="pb-2">
              <div className="flex items-center justify-between py-2">
                <h1 className="text-base font-normal tracking-tight text-black dark:text-white">
                  {isEditMode
                    ? `Edit release ${editingReleaseId ? `- ID:${editingReleaseId}` : ""}`
                    : `New release${onceDraftId ? ` - ID:${onceDraftId}` : ""}`}
                </h1>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => navigate("/dashboard")}
                  className="h-9 w-9 text-neutral-500 hover:text-black dark:hover:text-white rounded-md"
                  aria-label="Close"
                >
                  <X className="h-5 w-5" />
                </Button>
              </div>

              <UploadWizardStepper
                currentStep={currentStep}
                completedSteps={completedSteps}
                stepErrors={fieldValidation.stepErrors}
                stepAttempted={stepAttempted}
                onStepSelect={setCurrentStep}
              />
            </div>

            <div className="pt-6 space-y-6">
              {!user && (
                <div className="p-4 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-semibold text-black dark:text-white">Drafting as guest</p>
                    <p className="text-neutral-600 dark:text-neutral-400 text-xs">
                      Your release details are saved locally in this browser. Sign in or register to sync to your account and submit.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 rounded-md border-black dark:border-white text-black dark:text-white"
                    onClick={() => navigate(`/auth?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`)}
                  >
                    Sign In
                  </Button>
                </div>
              )}

              <div className="space-y-1">
                <h2 className="text-2xl sm:text-3xl font-normal tracking-tight text-foreground">
                  {activeStepMeta.title}
                </h2>
                <p className="text-sm text-neutral-500 dark:text-neutral-400">
                  {activeStepMeta.subtitle}
                </p>
              </div>

              {/* =========================================================
                  STEP 1: ARTIST DETAILS
                 ========================================================= */}
              {currentStep === 1 && (
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <Label htmlFor="primaryArtistName" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      Primary Artist Name *
                    </Label>
                    <Input
                      id="primaryArtistName"
                      value={form.primaryArtistName}
                      onChange={(e) => setForm({ ...form, primaryArtistName: e.target.value })}
                      onBlur={() => markTouched("primaryArtistName")}
                      placeholder="Artist or band name"
                      maxLength={120}
                      aria-invalid={getFieldIssue("primaryArtistName", 1)?.severity === "error"}
                      className={fieldInputClass("primaryArtistName", 1, "h-11 rounded-md")}
                    />
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Write your performing artist or band name exactly as you want it displayed.
                    </p>
                    <FieldValidationMessage issue={getFieldIssue("primaryArtistName", 1)} />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="featuredArtistsText" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      Featured Artists
                    </Label>
                    <Input
                      id="featuredArtistsText"
                      value={form.featuredArtistsText}
                      onChange={(e) => setForm({ ...form, featuredArtistsText: e.target.value })}
                      onBlur={() => markTouched("featuredArtistsText")}
                      placeholder="Yo Maps, Chef 187"
                      aria-invalid={getFieldIssue("featuredArtistsText", 1)?.severity === "error"}
                      className={fieldInputClass("featuredArtistsText", 1, "h-11 rounded-md")}
                    />
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Separate multiple featured guest artists with commas.
                    </p>
                    <FieldValidationMessage issue={getFieldIssue("featuredArtistsText", 1)} />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="songwriter" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      Songwriter Full Name *
                    </Label>
                    <Input
                      id="songwriter"
                      value={form.defaultSongwriterName}
                      onChange={(e) => setForm({ ...form, defaultSongwriterName: e.target.value })}
                      onBlur={() => markTouched("defaultSongwriterName")}
                      placeholder="Chanda Mwamba"
                      aria-invalid={getFieldIssue("defaultSongwriterName", 1)?.severity === "error"}
                      className={fieldInputClass("defaultSongwriterName", 1, "h-11 rounded-md")}
                    />
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Full legal name of the lyricist or songwriter for copyright registration.
                    </p>
                    <FieldValidationMessage issue={getFieldIssue("defaultSongwriterName", 1)} />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="composer" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      Composer Full Name *
                    </Label>
                    <Input
                      id="composer"
                      value={form.composerName}
                      onChange={(e) => setForm({ ...form, composerName: e.target.value })}
                      onBlur={() => markTouched("composerName")}
                      placeholder="Full legal name"
                      aria-invalid={getFieldIssue("composerName", 1)?.severity === "error"}
                      className={fieldInputClass("composerName", 1, "h-11 rounded-md")}
                    />
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Full legal name of the music composer or melody creator.
                    </p>
                    <FieldValidationMessage issue={getFieldIssue("composerName", 1)} />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="producer" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      Producer *
                    </Label>
                    <Input
                      id="producer"
                      value={form.producerName}
                      onChange={(e) => setForm({ ...form, producerName: e.target.value })}
                      onBlur={() => markTouched("producerName")}
                      placeholder="Producer name"
                      aria-invalid={getFieldIssue("producerName", 1)?.severity === "error"}
                      className={fieldInputClass("producerName", 1, "h-11 rounded-md")}
                    />
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Name of the music producer or beatmaker credited on this release.
                    </p>
                    <FieldValidationMessage issue={getFieldIssue("producer", 1) || getFieldIssue("producerName", 1)} />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="labelName" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      Record Label
                    </Label>
                    <Input
                      id="labelName"
                      value={form.labelName}
                      onChange={(e) => setForm({ ...form, labelName: e.target.value })}
                      onBlur={() => markTouched("labelName")}
                      placeholder="Label or independent"
                      aria-invalid={getFieldIssue("labelName", 1)?.severity === "error"}
                      className={fieldInputClass("labelName", 1, "h-11 rounded-md")}
                    />
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Enter your record label if you have one; otherwise enter your artist name.
                    </p>
                    <FieldValidationMessage issue={getFieldIssue("labelName", 1)} />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="spotifyUrl" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      Spotify Artist URL
                    </Label>
                    <Input
                      id="spotifyUrl"
                      value={form.spotifyArtistUrl}
                      onChange={(e) => setForm({ ...form, spotifyArtistUrl: e.target.value })}
                      onBlur={() => markTouched("spotifyArtistUrl")}
                      placeholder="https://open.spotify.com/artist/..."
                      aria-invalid={getFieldIssue("spotifyArtistUrl", 1)?.severity === "error"}
                      className={fieldInputClass("spotifyArtistUrl", 1, "h-11 rounded-md")}
                    />
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Link your verified Spotify profile to ensure tracks are mapped correctly.
                    </p>
                    <FieldValidationMessage issue={getFieldIssue("spotifyArtistUrl", 1)} />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="appleUrl" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      Apple Music Artist URL
                    </Label>
                    <Input
                      id="appleUrl"
                      value={form.appleMusicArtistUrl}
                      onChange={(e) => setForm({ ...form, appleMusicArtistUrl: e.target.value })}
                      onBlur={() => markTouched("appleMusicArtistUrl")}
                      placeholder="https://music.apple.com/artist/..."
                      aria-invalid={getFieldIssue("appleMusicArtistUrl", 1)?.severity === "error"}
                      className={fieldInputClass("appleMusicArtistUrl", 1, "h-11 rounded-md")}
                    />
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      Link your Apple Music artist profile to avoid creating a duplicate profile.
                    </p>
                    <FieldValidationMessage issue={getFieldIssue("appleMusicArtistUrl", 1)} />
                  </div>
                </div>
              )}

              {/* =========================================================
                  STEP 2: RELEASE INFORMATION, TRACKLIST & COPYRIGHT
                 ========================================================= */}
              {currentStep === 2 && (
                <div className="space-y-8">
                  <div className="space-y-5">
                    <div className="space-y-1.5">
                      <Label htmlFor="releaseTitle" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        Release Title *
                      </Label>
                      <Input
                        id="releaseTitle"
                        value={form.title}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm((prev) => ({ ...prev, title: val }));
                          if (form.releaseType === "single") {
                            setTracks((prev) => prev.map((t, i) => (i === 0 ? { ...t, title: val } : t)));
                          }
                        }}
                        onBlur={() => markTouched("title")}
                        placeholder="Release title"
                        aria-invalid={getFieldIssue("title", 2)?.severity === "error"}
                        className={fieldInputClass("title", 2, "h-11 rounded-md")}
                      />
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Write the name of this release exactly as you want it to appear on music platforms.
                      </p>
                      <FieldValidationMessage issue={getFieldIssue("title", 2)} />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="languageCode" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        Language of the title *
                      </Label>
                      <Select
                        value={form.languageCode}
                        onValueChange={(v) => {
                          setForm({ ...form, languageCode: v });
                          markTouched("languageCode");
                        }}
                      >
                        <SelectTrigger id="languageCode" className={fieldInputClass("languageCode", 2, "h-11 rounded-md")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ONCE_LANGUAGE_OPTIONS.map((lang) => (
                            <SelectItem key={lang.code} value={lang.code}>
                              {lang.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Select the language the release title is written in.
                      </p>
                      <FieldValidationMessage issue={getFieldIssue("languageCode", 2)} />
                    </div>

                    {/* Is this a version of another release? matching Screenshot 1 */}
                    <div className="space-y-3 pt-1">
                      <p className="text-sm font-medium text-foreground">Is this a version of another release?</p>
                      <div className="space-y-3">
                        <label className="flex items-start gap-3 text-sm cursor-pointer">
                          <input
                            type="radio"
                            name="isReleaseVersion"
                            checked={!isVersionOfRelease && !form.titleVersion}
                            onChange={() => {
                              setIsVersionOfRelease(false);
                              setForm((prev) => ({ ...prev, titleVersion: "" }));
                            }}
                            className="mt-0.5 w-4 h-4 text-black focus:ring-black accent-black shrink-0"
                          />
                          <span className="leading-snug">No – This is the original version</span>
                        </label>
                        <label className="flex items-start gap-3 text-sm cursor-pointer">
                          <input
                            type="radio"
                            name="isReleaseVersion"
                            checked={isVersionOfRelease || Boolean(form.titleVersion)}
                            onChange={() => setIsVersionOfRelease(true)}
                            className="mt-0.5 w-4 h-4 text-black focus:ring-black accent-black shrink-0"
                          />
                          <span className="leading-snug">Yes – This is a version of the original (e.g., Remastered, Live, Remix, etc.)</span>
                        </label>
                      </div>

                      <div className="space-y-1.5 pt-2">
                        <Label htmlFor="titleVersion" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                          Title Version
                        </Label>
                        <Input
                          id="titleVersion"
                          value={form.titleVersion}
                          onChange={(e) => {
                            const val = e.target.value;
                            setForm({ ...form, titleVersion: val });
                            if (val.trim().length > 0) setIsVersionOfRelease(true);
                          }}
                          onBlur={() => markTouched("titleVersion")}
                          placeholder="Remix, Acoustic, Live"
                          aria-invalid={getFieldIssue("titleVersion", 2)?.severity === "error"}
                          className={fieldInputClass("titleVersion", 2, "h-11 rounded-md")}
                        />
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">
                          Specify if this release is an alternate mix, acoustic, live, or remastered version.
                        </p>
                        <FieldValidationMessage issue={getFieldIssue("titleVersion", 2)} />
                      </div>
                    </div>

                    {/* Release type selector matching Screenshot 5 */}
                    <div className="space-y-2 pt-2">
                      <h3 className="text-xl font-semibold tracking-tight text-foreground">Release type</h3>
                      <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                        We have identified your release as {form.releaseType === "ep" ? "EP" : form.releaseType === "album" ? "Album" : "Single"}. You can modify the release type, but some platforms may mark it according to their rules.
                      </p>
                      <div className="space-y-1.5 pt-1">
                        <Label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                          Release type *
                        </Label>
                        <Select
                          value={form.releaseType}
                          disabled={isEditMode}
                          onValueChange={(v) => handleReleaseTypeChange(v as "single" | "ep" | "album")}
                        >
                          <SelectTrigger className="h-11 rounded-md">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="single">Single (1 track)</SelectItem>
                            <SelectItem value="ep">EP (4–6 tracks)</SelectItem>
                            <SelectItem value="album">Album (7+ tracks)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        Primary Genre *
                      </Label>
                      <Select
                        value={form.genre}
                        onValueChange={(v) => {
                          setForm({ ...form, genre: v });
                          markTouched("genre");
                        }}
                      >
                        <SelectTrigger className={fieldInputClass("genre", 2, "h-11 rounded-md")}>
                          <SelectValue placeholder="Choose genre" />
                        </SelectTrigger>
                        <SelectContent>
                          {ONCE_GENRE_OPTIONS.map((g) => (
                            <SelectItem key={g} value={g}>{g}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">Select the main musical genre.</p>
                      <FieldValidationMessage issue={getFieldIssue("genre", 2)} />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        Secondary Genre
                      </Label>
                      <Select
                        value={form.subGenre || "__none__"}
                        onValueChange={(v) => setForm({ ...form, subGenre: v === "__none__" ? "" : v })}
                      >
                        <SelectTrigger className="h-11 rounded-md">
                          <SelectValue placeholder="Optional sub-genre" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">None</SelectItem>
                          {ONCE_SUBGENRE_OPTIONS.map((sg) => (
                            <SelectItem key={sg} value={sg}>{sg}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">Optional sub-genre or styling.</p>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="releaseDate" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        Target Release Date *
                      </Label>
                      <Input
                        id="releaseDate"
                        type="date"
                        value={form.releaseDate}
                        onChange={(e) => setForm({ ...form, releaseDate: e.target.value })}
                        onBlur={() => markTouched("releaseDate")}
                        aria-invalid={getFieldIssue("releaseDate", 2)?.severity === "error"}
                        className={fieldInputClass("releaseDate", 2, "h-11 rounded-md")}
                      />
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Recommended at least 14 days ahead for Spotify/Apple editorial consideration.
                      </p>
                      <FieldValidationMessage issue={getFieldIssue("releaseDate", 2)} />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="releaseDesc" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        Release Description
                      </Label>
                      <Textarea
                        id="releaseDesc"
                        value={form.description}
                        onChange={(e) => setForm({ ...form, description: e.target.value })}
                        onBlur={() => markTouched("description")}
                        placeholder="Optional background notes for reviewers or playlist curators"
                        rows={3}
                        aria-invalid={getFieldIssue("description", 2)?.severity === "error"}
                        className={fieldInputClass("description", 2, "rounded-md")}
                      />
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Optional background notes for playlist curators and reviewers.
                      </p>
                      <FieldValidationMessage issue={getFieldIssue("description", 2)} />
                    </div>
                  </div>

                  {/* Tracklist Section */}
                  <div className="space-y-4 pt-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xl font-semibold tracking-tight text-foreground">
                        Tracklist ({tracks.length})
                      </h3>
                      {form.releaseType !== "single" && !isEditMode && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setTracks((prev) => [...prev, createEmptyTrack(prev.length + 1)])}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add track
                        </Button>
                      )}
                    </div>
                    <FieldValidationMessage issue={getFieldIssue("tracklist", 2)} />

                    <div className="space-y-4">
                      {tracks.map((tr, idx) => {
                        const titleKey = `tracks.${idx}.title`;
                        const isrcKey = `tracks.${idx}.isrc`;
                        const displayTitle =
                          form.releaseType === "single" && idx === 0
                            ? form.title || "Single Track"
                            : tr.title || `Track ${idx + 1}`;
                        return (
                          <div
                            key={tr.id}
                            className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 overflow-hidden"
                          >
                            <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-neutral-200 dark:border-neutral-800">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="text-neutral-400 font-mono text-base font-bold select-none">≡</span>
                                <span className="text-sm font-semibold text-foreground truncate">
                                  {idx + 1}. {displayTitle}
                                </span>
                              </div>
                            </div>

                            <div className="p-4 space-y-4">
                              <div className="space-y-1.5">
                                <Label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                                  Track Title *
                                </Label>
                                <Input
                                  value={form.releaseType === "single" && idx === 0 ? form.title : tr.title}
                                  disabled={form.releaseType === "single" && idx === 0}
                                  onChange={(e) =>
                                    setTracks((prev) =>
                                      prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                                    )
                                  }
                                  onBlur={() => markTouched(titleKey)}
                                  placeholder="Track title"
                                  aria-invalid={getFieldIssue(titleKey, 2)?.severity === "error"}
                                  className={fieldInputClass(titleKey, 2, "h-11 rounded-md")}
                                />
                                <FieldValidationMessage issue={getFieldIssue(titleKey, 2)} />
                              </div>

                              <div className="space-y-1.5">
                                <Label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                                  Recording Origin *
                                </Label>
                                <Select
                                  value={tr.trackType}
                                  onValueChange={(v) =>
                                    setTracks((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, trackType: v as "original" | "cover" | "public_domain" } : item
                                      )
                                    )
                                  }
                                >
                                  <SelectTrigger className="h-11 rounded-md">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="original">Original Recording</SelectItem>
                                    <SelectItem value="cover">Cover Song</SelectItem>
                                    <SelectItem value="public_domain">Public Domain</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>

                              <div className="space-y-1.5">
                                <Label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                                  Explicit Content *
                                </Label>
                                <div className="grid grid-cols-2 gap-2">
                                  <Button
                                    type="button"
                                    variant={!tr.explicitFlag ? "default" : "outline"}
                                    onClick={() =>
                                      setTracks((prev) =>
                                        prev.map((item, i) => (i === idx ? { ...item, explicitFlag: false } : item))
                                      )
                                    }
                                  >
                                    Clean
                                  </Button>
                                  <Button
                                    type="button"
                                    variant={tr.explicitFlag ? "destructive" : "outline"}
                                    onClick={() =>
                                      setTracks((prev) =>
                                        prev.map((item, i) => (i === idx ? { ...item, explicitFlag: true } : item))
                                      )
                                    }
                                  >
                                    Explicit
                                  </Button>
                                </div>
                              </div>

                              <div className="space-y-1.5">
                                <Label className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                                  ISRC (optional)
                                </Label>
                                <Input
                                  value={tr.isrc}
                                  onChange={(e) =>
                                    setTracks((prev) =>
                                      prev.map((item, i) => (i === idx ? { ...item, isrc: e.target.value } : item))
                                    )
                                  }
                                  onBlur={() => markTouched(isrcKey)}
                                  placeholder="Auto-assigned if blank"
                                  aria-invalid={getFieldIssue(isrcKey, 2)?.severity === "error"}
                                  className={fieldInputClass(isrcKey, 2, "h-11 rounded-md font-mono")}
                                />
                                <FieldValidationMessage issue={getFieldIssue(isrcKey, 2)} />
                              </div>
                            </div>

                            {form.releaseType !== "single" && tracks.length > 1 && !isEditMode && (
                              <div className="px-4 py-2.5 border-t border-neutral-200 dark:border-neutral-800 flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => setTracks((prev) => prev.filter((_, i) => i !== idx))}
                                  className="text-xs text-neutral-500 hover:text-destructive flex items-center gap-1.5 transition-colors"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Remove track
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Label and licenses Section matching Screenshots 3 & 4 */}
                  <div className="space-y-5 pt-2">
                    <h3 className="text-xl font-semibold tracking-tight text-foreground">Label and licenses</h3>

                    <div className="space-y-1.5">
                      <Label htmlFor="step2Label" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        Label
                      </Label>
                      <Input
                        id="step2Label"
                        value={form.labelName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            labelName: val,
                            clineOwner: autoSyncCopyright ? val || prev.primaryArtistName : prev.clineOwner,
                            plineOwner: autoSyncCopyright ? val || prev.primaryArtistName : prev.plineOwner,
                          }));
                        }}
                        placeholder="Label"
                        className="h-11 rounded-md"
                      />
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Enter your record label if you have one; otherwise you can enter your own name.
                      </p>
                    </div>

                    <label className="flex items-start gap-3 text-sm cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={autoSyncCopyright}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setAutoSyncCopyright(checked);
                          if (checked) {
                            const owner = form.labelName.trim() || form.primaryArtistName.trim();
                            if (owner) {
                              setForm((prev) => ({
                                ...prev,
                                clineOwner: owner,
                                plineOwner: owner,
                              }));
                            }
                          }
                        }}
                        className="mt-0.5 w-4 h-4 rounded text-black focus:ring-black accent-black shrink-0"
                      />
                      <span className="text-sm text-foreground leading-snug">
                        Set as the copyright (©) and phonographic (℗) rights holder.
                      </span>
                    </label>

                    <div className="space-y-1.5">
                      <Label htmlFor="clineOwner" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        © Copyright holder *
                      </Label>
                      <Input
                        id="clineOwner"
                        value={form.clineOwner}
                        onChange={(e) => setForm({ ...form, clineOwner: e.target.value })}
                        onBlur={() => markTouched("clineOwner")}
                        placeholder="© Copyright holder"
                        aria-invalid={getFieldIssue("clineOwner", 2)?.severity === "error"}
                        className={fieldInputClass("clineOwner", 2, "h-11 rounded-md")}
                      />
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Indicate the person or entity that owns the copyright to the musical work, such as the composition (lyrics and melody).
                      </p>
                      <FieldValidationMessage issue={getFieldIssue("clineOwner", 2)} />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="clineYear" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        C-Line Year *
                      </Label>
                      <Input
                        id="clineYear"
                        value={form.clineYear}
                        onChange={(e) => setForm({ ...form, clineYear: e.target.value })}
                        onBlur={() => markTouched("clineYear")}
                        placeholder="2026"
                        maxLength={4}
                        aria-invalid={getFieldIssue("clineYear", 2)?.severity === "error"}
                        className={fieldInputClass("clineYear", 2, "h-11 rounded-md")}
                      />
                      <FieldValidationMessage issue={getFieldIssue("clineYear", 2)} />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="plineOwner" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        ℗ Phonographic rights holder *
                      </Label>
                      <Input
                        id="plineOwner"
                        value={form.plineOwner}
                        onChange={(e) => setForm({ ...form, plineOwner: e.target.value })}
                        onBlur={() => markTouched("plineOwner")}
                        placeholder="℗ Phonographic rights holder"
                        aria-invalid={getFieldIssue("plineOwner", 2)?.severity === "error"}
                        className={fieldInputClass("plineOwner", 2, "h-11 rounded-md")}
                      />
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Indicate the person or entity that owns the rights to the sound recording (master).
                      </p>
                      <FieldValidationMessage issue={getFieldIssue("plineOwner", 2)} />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="plineYear" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        P-Line Year *
                      </Label>
                      <Input
                        id="plineYear"
                        value={form.plineYear}
                        onChange={(e) => setForm({ ...form, plineYear: e.target.value })}
                        onBlur={() => markTouched("plineYear")}
                        placeholder="2026"
                        maxLength={4}
                        aria-invalid={getFieldIssue("plineYear", 2)?.severity === "error"}
                        className={fieldInputClass("plineYear", 2, "h-11 rounded-md")}
                      />
                      <FieldValidationMessage issue={getFieldIssue("plineYear", 2)} />
                    </div>
                  </div>

                  {/* Previous information matching Screenshots 3 & 4 */}
                  <div className="space-y-4 pt-2">
                    <h3 className="text-xl font-semibold tracking-tight text-foreground">Previous information</h3>
                    <div className="space-y-3">
                      <p className="text-sm font-medium text-foreground">Has this release been previously distributed?</p>
                      <div className="space-y-3">
                        <label className="flex items-center gap-3 text-sm cursor-pointer">
                          <input
                            type="radio"
                            name="previouslyDistributed"
                            checked={!form.hasOriginalReleaseDate}
                            onChange={() => {
                              setForm((prev) => ({
                                ...prev,
                                hasOriginalReleaseDate: false,
                                originalReleaseDate: "",
                              }));
                            }}
                            className="w-4 h-4 text-black focus:ring-black accent-black shrink-0"
                          />
                          <span>No</span>
                        </label>
                        <label className="flex items-center gap-3 text-sm cursor-pointer">
                          <input
                            type="radio"
                            name="previouslyDistributed"
                            checked={form.hasOriginalReleaseDate}
                            onChange={() => {
                              setForm((prev) => ({ ...prev, hasOriginalReleaseDate: true }));
                              markTouched("originalReleaseDate");
                            }}
                            className="w-4 h-4 text-black focus:ring-black accent-black shrink-0"
                          />
                          <span>Yes</span>
                        </label>
                      </div>
                    </div>

                    {form.hasOriginalReleaseDate && (
                      <div className="space-y-1.5 pt-1">
                        <Label htmlFor="originalReleaseDate" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                          Original Release Date *
                        </Label>
                        <Input
                          id="originalReleaseDate"
                          type="date"
                          value={form.originalReleaseDate}
                          max={new Date().toISOString().slice(0, 10)}
                          onChange={(e) => setForm({ ...form, originalReleaseDate: e.target.value })}
                          onBlur={() => markTouched("originalReleaseDate")}
                          aria-invalid={getFieldIssue("originalReleaseDate", 2)?.severity === "error"}
                          className={fieldInputClass("originalReleaseDate", 2, "h-11 rounded-md")}
                        />
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">
                          Indicate the date this release was originally made public.
                        </p>
                        <FieldValidationMessage issue={getFieldIssue("originalReleaseDate", 2)} />
                      </div>
                    )}
                  </div>

                  {/* Identifiers Section matching Screenshot 4 */}
                  <div className="space-y-3 pt-2">
                    <h3 className="text-xl font-semibold tracking-tight text-foreground">Identifiers</h3>
                    <label className="flex items-start gap-3 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoAssignCatalog}
                        onChange={(e) => setAutoAssignCatalog(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded text-black focus:ring-black accent-black shrink-0"
                      />
                      <div>
                        <span className="text-sm text-foreground leading-snug">
                          Automatically assign the catalog reference code and ISRC
                        </span>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                          Standard global identifiers (ISRC and UPC) will be generated automatically for free if not supplied.
                        </p>
                      </div>
                    </label>
                  </div>
                </div>
              )}

              {/* =========================================================
                  STEP 3: AUDIO & COVER ART UPLOADS
                 ========================================================= */}
              {currentStep === 3 && (
                <div className="space-y-8">
                  {/* Cover Art matching Screenshot 2 */}
                  <div className="space-y-4">
                    <h3 className="text-xl font-semibold tracking-tight text-foreground">Cover art</h3>

                    <div
                      onClick={() => !coverUploading && coverInputRef.current?.click()}
                      className={cn(
                        "rounded-md border border-dashed min-h-[280px] sm:min-h-[320px] flex flex-col items-center justify-center p-8 text-center transition-colors cursor-pointer",
                        coverPreview || form.coverArtFileUrl
                          ? "border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900/50"
                          : "border-neutral-400 dark:border-neutral-600 hover:border-black dark:hover:border-white hover:bg-neutral-50 dark:hover:bg-neutral-900/40"
                      )}
                    >
                      {coverPreview || form.coverArtFileUrl ? (
                        <div className="space-y-4" onClick={(e) => e.stopPropagation()}>
                          <img
                            src={coverPreview || form.coverArtFileUrl}
                            alt="Cover art preview"
                            onError={(e) => handleCoverImageError(e, localCoverBlobRef.current)}
                            className="mx-auto w-48 h-48 sm:w-56 sm:h-56 object-cover rounded-md border border-neutral-200 dark:border-neutral-800"
                          />
                          {form.coverArtMetadata && (
                            <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                              {form.coverArtMetadata.width} × {form.coverArtMetadata.height} px • {(form.coverArtMetadata.fileSizeBytes / 1024 / 1024).toFixed(2)} MB
                            </p>
                          )}
                          {coverUploading && (
                            <div className="max-w-xs mx-auto space-y-1.5">
                              <Progress value={coverUploadProgress} className="h-1.5" />
                              <p className="text-xs text-neutral-500 dark:text-neutral-400">Uploading {coverUploadProgress}%</p>
                            </div>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={coverUploading}
                            onClick={() => coverInputRef.current?.click()}
                            className="rounded-md border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                          >
                            Replace artwork
                          </Button>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <Upload className="mx-auto h-7 w-7 text-neutral-500 dark:text-neutral-400" strokeWidth={1.75} />
                          <div className="space-y-1">
                            <p className="text-sm font-semibold text-black dark:text-white">
                              Select the image file
                            </p>
                            <p className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">or</p>
                            <p className="text-sm font-semibold text-black dark:text-white">
                              drag it here
                            </p>
                          </div>
                        </div>
                      )}
                      <input
                        ref={coverInputRef}
                        type="file"
                        accept={CLIENT_COVER_SPECS.acceptAttr}
                        onChange={handleCoverFileSelect}
                        className="hidden"
                      />
                    </div>

                    {coverError ? (
                      <div className="p-3 rounded-md border border-destructive/30 bg-destructive/10 text-xs text-destructive flex items-start gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                        <span>{coverError}</span>
                      </div>
                    ) : (
                      <FieldValidationMessage issue={getFieldIssue("coverArtFileUrl", 3)} />
                    )}

                    {/* Image file requirements matching Screenshot 2 */}
                    <div className="pt-1 text-xs space-y-1.5 text-neutral-500 dark:text-neutral-400">
                      <p className="font-semibold text-sm text-foreground">Image file requirements</p>
                      <p>Format: JPEG, TIFF or PNG</p>
                      <p>Aspect ratio: Square (1:1)</p>
                      <p>Minimum resolution: 3000x3000 px</p>
                      <p>Maximum resolution: 5000x5000 px</p>
                      <p>Color space: RGB, 24-bit</p>
                      <p>Max file size: 36 MB</p>
                    </div>
                  </div>

                  {/* Master Audio Files matching Screenshot 5 */}
                  <div className="space-y-4 pt-2">
                    <div className="space-y-1">
                      <h3 className="text-xl font-semibold tracking-tight text-foreground">Audio files</h3>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Upload uncompressed master audio for every track on this release.
                      </p>
                    </div>

                    <div className="space-y-5">
                      {tracks.map((tr, idx) => {
                        const isExpanded = expandedTrackIds[tr.id] ?? true;
                        const trackTitle = form.releaseType === "single" && idx === 0 ? form.title || "Single Track" : tr.title || `Track ${idx + 1}`;
                        const hasAudio = Boolean(tr.audioFileUrl);
                        const isCurrentPlaying = playingTrackId === tr.id;
                        const durationFormatted = tr.audioMetadata?.durationSeconds
                          ? formatDurationMmSs(tr.audioMetadata.durationSeconds)
                          : "03:52";

                        return (
                          <div key={tr.id} className="space-y-3">
                            <div className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 overflow-hidden">
                              {/* Track Header matching Screenshot 5 */}
                              <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className="text-neutral-500 font-mono text-base font-bold select-none">
                                    ≡
                                  </span>
                                  <span className="font-semibold text-sm text-black dark:text-white truncate">
                                    {idx + 1}. {trackTitle}
                                  </span>
                                </div>

                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => toggleTrackExpand(tr.id)}
                                  className="h-8 px-3 text-xs font-medium rounded-md border-neutral-300 dark:border-neutral-700"
                                >
                                  <Plus className="h-3.5 w-3.5 mr-1" />
                                  {isExpanded ? "Close data" : "Add data"}
                                </Button>
                              </div>

                              {/* Audio player strip matching Screenshot 5 */}
                              <div className="px-4 pb-4 flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (tr.audioFileUrl) {
                                      toggleAudioPlayback(tr.id, tr.audioFileUrl);
                                    }
                                  }}
                                  disabled={!hasAudio}
                                  className={cn(
                                    "h-9 w-9 rounded-full flex items-center justify-center shrink-0 transition-colors",
                                    hasAudio
                                      ? "bg-black text-white dark:bg-white dark:text-black hover:opacity-90 cursor-pointer"
                                      : "bg-neutral-300 dark:bg-neutral-800 text-neutral-500 cursor-not-allowed"
                                  )}
                                  aria-label={isCurrentPlaying ? "Pause audio" : "Play audio preview"}
                                >
                                  {isCurrentPlaying ? (
                                    <Pause className="h-4 w-4 fill-current" />
                                  ) : (
                                    <Play className="h-4 w-4 fill-current ml-0.5" />
                                  )}
                                </button>

                                <span className="text-xs font-mono text-neutral-500 w-10 text-right tabular-nums">
                                  {isCurrentPlaying ? playbackCurrentTime : "00:00"}
                                </span>

                                <div className="flex-1 relative h-2 bg-neutral-200 dark:bg-neutral-800 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-black dark:bg-white transition-all duration-150 rounded-full"
                                    style={{ width: `${isCurrentPlaying ? playbackProgress : hasAudio ? 100 : 0}%` }}
                                  />
                                </div>

                                <span className="text-xs font-mono text-neutral-500 w-10 tabular-nums">
                                  {hasAudio ? durationFormatted : "--:--"}
                                </span>
                              </div>

                              {/* Collapsible Track Data Section matching Screenshot 5 */}
                              <div className="border-t border-neutral-200 dark:border-neutral-800 px-4 py-3 space-y-3">
                                <button
                                  type="button"
                                  onClick={() => toggleTrackExpand(tr.id)}
                                  className="w-full flex items-center justify-between text-left"
                                >
                                  <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                                    Track data
                                  </span>
                                  {isExpanded ? (
                                    <ChevronUp className="h-4 w-4 text-neutral-500" />
                                  ) : (
                                    <ChevronDown className="h-4 w-4 text-neutral-500" />
                                  )}
                                </button>

                                {isExpanded && (
                                  <div className="space-y-2.5">
                                    {hasAudio ? (
                                      <p className="text-xs text-neutral-600 dark:text-neutral-400">
                                        {tr.audioFileName || "Audio ready"}
                                        {[
                                          tr.audioMetadata?.format,
                                          tr.audioMetadata?.sampleRateHz ? `${(tr.audioMetadata.sampleRateHz / 1000).toFixed(1)} kHz` : null,
                                          tr.audioMetadata?.bitDepth ? `${tr.audioMetadata.bitDepth}-bit` : null,
                                        ].filter(Boolean).length > 0
                                          ? ` • ${[
                                              tr.audioMetadata?.format,
                                              tr.audioMetadata?.sampleRateHz ? `${(tr.audioMetadata.sampleRateHz / 1000).toFixed(1)} kHz` : null,
                                              tr.audioMetadata?.bitDepth ? `${tr.audioMetadata.bitDepth}-bit` : null,
                                            ].filter(Boolean).join(" • ")}`
                                          : ""}
                                      </p>
                                    ) : (
                                      <div className="text-xs text-neutral-600 dark:text-neutral-400 flex items-center gap-2 py-1">
                                        <AlertCircle className="h-4 w-4 text-neutral-500 shrink-0" />
                                        <span>Required data is missing.</span>
                                      </div>
                                    )}

                                    {tr.uploading && (
                                      <div className="space-y-1.5">
                                        <Progress value={tr.uploadProgress} className="h-1.5" />
                                        <p className="text-xs text-neutral-500">Uploading audio {tr.uploadProgress}%</p>
                                      </div>
                                    )}

                                    {tr.uploadError && (
                                      <div className="p-2.5 rounded-md border border-destructive/30 bg-destructive/10 text-xs text-destructive flex items-start gap-2">
                                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                                        <span>{tr.uploadError}</span>
                                      </div>
                                    )}

                                    <FieldValidationMessage issue={getFieldIssue(`tracks.${idx}.audioFileUrl`, 3)} />
                                  </div>
                                )}
                              </div>

                              {/* Bottom Remove track footer matching Screenshot 5 */}
                              {form.releaseType !== "single" && tracks.length > 1 && !isEditMode && (
                                <div className="border-t border-neutral-200 dark:border-neutral-800 px-4 py-3 flex justify-end">
                                  <button
                                    type="button"
                                    onClick={() => setTracks((prev) => prev.filter((_, i) => i !== idx))}
                                    className="text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:text-destructive flex items-center gap-1.5 transition-colors"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Remove track
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Dashed audio dropzone matching Screenshot 5 */}
                            <label className="block cursor-pointer">
                              <input
                                type="file"
                                accept={CLIENT_AUDIO_SPECS.acceptAttr}
                                onChange={(e) => handleTrackAudioSelect(idx, e)}
                                className="hidden"
                                disabled={tr.uploading}
                              />
                              <div className="rounded-md border border-dashed border-neutral-400 dark:border-neutral-600 hover:border-black dark:hover:border-white py-5 px-4 text-center transition-colors bg-transparent hover:bg-neutral-50 dark:hover:bg-neutral-900/40">
                                <Music className="mx-auto h-5 w-5 text-neutral-600 dark:text-neutral-400 mb-1.5" />
                                <p className="text-xs font-semibold text-black dark:text-white">
                                  {tr.audioFileUrl ? "Replace audio file" : "Select audio file or drag it here"}
                                </p>
                                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1">
                                  WAV, FLAC, or high-quality MP3 (44.1 kHz, 16-bit or 24-bit)
                                </p>
                              </div>
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* =========================================================
                  STEP 4: DISTRIBUTION STORES & WORKFLOW
                 ========================================================= */}
              {currentStep === 4 && (
                <div className="space-y-6">
                  <div>
                    <StoreSelector
                      selectedStoreIds={form.distributionStoreIds}
                      onChange={(ids) => {
                        setForm({ ...form, distributionStoreIds: ids });
                        markTouched("distributionStoreIds");
                      }}
                      languageCode={form.languageCode}
                    />
                    <FieldValidationMessage issue={getFieldIssue("distributionStoreIds", 4)} />
                  </div>

                  <Separator />

                  <div className="space-y-1.5">
                    <Label htmlFor="step4ReleaseDate" className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                      Confirm Go-Live Release Date *
                    </Label>
                    <Input
                      id="step4ReleaseDate"
                      type="date"
                      value={form.releaseDate}
                      onChange={(e) => setForm({ ...form, releaseDate: e.target.value })}
                      onBlur={() => markTouched("step4ReleaseDate")}
                      aria-invalid={getFieldIssue("step4ReleaseDate", 4)?.severity === "error"}
                      className={fieldInputClass("step4ReleaseDate", 4, "h-11 rounded-md")}
                    />
                    <FieldValidationMessage issue={getFieldIssue("step4ReleaseDate", 4)} />
                  </div>

                  {!isEditMode && (
                    <>
                      <Separator />
                      <div className="space-y-3">
                        <Label className="text-sm font-semibold">Distribution Workflow *</Label>
                        <div className="grid grid-cols-1 gap-4">
                          <button
                            type="button"
                            onClick={() => setForm({ ...form, distributionMode: "manual_k70" })}
                            className="p-4 rounded-md border text-left space-y-1.5 transition-colors border-black dark:border-white bg-neutral-50 dark:bg-neutral-900"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-medium text-sm text-black dark:text-white">
                                {FREE_UPLOAD_MODE ? "Zedbute Standard (Free)" : `Zedbute Standard (K${manualPriceZmw})`}
                              </span>
                              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                                {FREE_UPLOAD_MODE ? "Free Submission" : "Mobile Money"}
                              </span>
                            </div>
                            <p className="text-xs text-neutral-600 dark:text-neutral-400">
                              {FREE_UPLOAD_MODE
                                ? "Upload and submit your Single, EP, or Album for free right now."
                                : `Pay in Kwacha via MTN MoMo or Airtel Money (K${manualPriceZmw} single / EP / Album).`}
                            </p>
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* =========================================================
                  STEP 5: VALIDATE, QUOTE & SUBMIT
                 ========================================================= */}
              {currentStep === 5 && (
                <div className="space-y-6">
                  <div className="flex items-center gap-4 pb-5 border-b border-border">
                    {coverPreview || form.coverArtFileUrl ? (
                      <img
                        src={coverPreview || form.coverArtFileUrl}
                        alt="Cover"
                        onError={(e) => handleCoverImageError(e, localCoverBlobRef.current)}
                        className="w-16 h-16 rounded-md object-cover border border-border shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-md bg-muted flex items-center justify-center shrink-0 text-xs text-muted-foreground">
                        Art
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5 text-xs">
                      <p className="font-semibold text-base truncate">{form.title || "Untitled Release"}</p>
                      <p className="text-muted-foreground truncate">
                        {form.primaryArtistName || "No artist"} / {form.releaseType.toUpperCase()} / {form.genre}
                      </p>
                      <p className="text-muted-foreground">
                        {tracks.length} track(s), {form.distributionStoreIds.length} stores, release {form.releaseDate}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      onClick={runValidationAndQuote}
                      disabled={validatingReport}
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${validatingReport ? "animate-spin" : ""}`} />
                      Re-check
                    </Button>
                  </div>

                  <MetadataValidationBanner
                    report={validationReport}
                    loading={validatingReport}
                    onJumpToField={(field) => {
                      const targetStep = fieldToStep(field);
                      setStepAttempted((prev) => ({ ...prev, [targetStep]: true }));
                      setCurrentStep(targetStep);
                    }}
                  />

                  {!isEditMode && form.distributionMode === "once_api" ? (
                    <div className="p-4 rounded-md border border-border bg-muted/20 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm">Release Credit Quote</span>
                        {quoteLoading && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
                      </div>

                      {quoteData ? (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
                          <div>
                            <p className="text-muted-foreground">Release Cost</p>
                            <p className="font-semibold text-sm">
                              {quoteData.cost?.totalCredits ?? tracks.length} Credit(s) ($
                              {quoteData.cost?.totalUsd ?? tracks.length})
                            </p>
                          </div>
                          <div>
                            <p className="text-muted-foreground">Available Balance</p>
                            <p className="font-semibold text-sm">
                              {quoteData.accountCredits ??
                                (quoteData.balance as any)?.available ??
                                quoteData.balance?.currentCredits ??
                                0}{" "}
                              Credits
                            </p>
                          </div>
                          <div className="col-span-2 sm:col-span-1">
                            <p className="text-muted-foreground">Status</p>
                            <p
                              className={`font-semibold text-sm ${
                                quoteData.balance?.covered ? "text-foreground" : "text-destructive"
                              }`}
                            >
                              {quoteData.balance?.covered ? "Covered" : "Insufficient Credits"}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <p className="text-muted-foreground">
                          {quoteNotice ||
                            "Standard credit rate applies for automated global store delivery."}
                        </p>
                      )}
                    </div>
                  ) : !isEditMode ? (
                    FREE_UPLOAD_MODE ? (
                      <div className="p-4 rounded-md border border-border bg-muted/20 text-xs space-y-1">
                        <p className="font-semibold text-foreground">
                          Free Release Upload
                        </p>
                        <p className="text-muted-foreground">
                          No payment required right now. Submitting saves your release for review and distribution within 2 weeks.
                        </p>
                      </div>
                    ) : (
                      <div className="p-4 rounded-md border border-border bg-muted/20 text-xs space-y-1">
                        <p className="font-semibold text-foreground">
                          Zedbute Standard Distribution Fee: K
                          {form.releaseType === "ep" ? 200 : form.releaseType === "album" ? 500 : manualPriceZmw}
                        </p>
                        <p className="text-muted-foreground">
                          After confirming, your release will be saved and you will complete payment via MTN MoMo or Airtel Money.
                        </p>
                      </div>
                    )
                  ) : null}

                  <div className="space-y-3 pt-1">
                    <div>
                      <div className="flex items-start space-x-3 rounded-md border border-border p-4">
                        <Checkbox
                          id="rightsConfirmed"
                          checked={form.rightsConfirmed}
                          onCheckedChange={(checked) => {
                            setForm({ ...form, rightsConfirmed: Boolean(checked) });
                            markTouched("rightsConfirmed");
                          }}
                        />
                        <div className="space-y-1">
                          <Label htmlFor="rightsConfirmed" className="cursor-pointer font-medium text-sm">
                            I own or control all rights to distribute this release *
                          </Label>
                          <p className="text-xs text-muted-foreground">
                            I confirm all samples, covers, and audio stems are cleared and all contributor credits are accurate.
                          </p>
                        </div>
                      </div>
                      <FieldValidationMessage issue={getFieldIssue("rightsConfirmed", 5)} />
                    </div>

                    {!isEditMode && (
                      <div>
                        <div className="flex items-start space-x-3 rounded-md border border-border p-4">
                          <Checkbox
                            id="submissionConfirmed"
                            checked={form.submissionConfirmed}
                            onCheckedChange={(checked) => {
                              setForm({ ...form, submissionConfirmed: Boolean(checked) });
                              markTouched("submissionConfirmed");
                            }}
                          />
                          <div className="space-y-1">
                            <Label htmlFor="submissionConfirmed" className="cursor-pointer font-medium text-sm">
                              Confirm release metadata and submit for distribution *
                            </Label>
                            <p className="text-xs text-muted-foreground">
                              {FREE_UPLOAD_MODE
                                ? "Submitting saves your release for review and distribution."
                                : form.distributionMode === "once_api"
                                ? "Submitting dispatches this release for automated global store delivery."
                                : "Submitting saves this release and proceeds to Zedbute Mobile Money checkout."}
                            </p>
                          </div>
                        </div>
                        <FieldValidationMessage issue={getFieldIssue("submissionConfirmed", 5)} />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Bottom Step Navigation matching reference Continue footer */}
              <div className="pt-5 mt-8 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (currentStep === 1) navigate("/dashboard");
                    else {
                      setCurrentStep((s) => Math.max(1, s - 1));
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }
                  }}
                >
                  {currentStep === 1 ? "Cancel" : "Previous step"}
                </Button>

                {currentStep < 5 ? (
                  <Button
                    type="button"
                    onClick={handleNextStep}
                    className="bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200 px-6 h-10 rounded-md font-medium"
                  >
                    Continue
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={handleFinalSubmit}
                    disabled={
                      submitting ||
                      validatingReport ||
                      (validationReport !== null && !validationReport.valid) ||
                      !form.rightsConfirmed ||
                      (!isEditMode && !form.submissionConfirmed)
                    }
                    className="bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200 px-6 h-10 rounded-md font-medium"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                        {isEditMode ? "Saving..." : "Submitting..."}
                      </>
                    ) : isEditMode ? (
                      "Save changes"
                    ) : FREE_UPLOAD_MODE ? (
                      "Submit Release (Free)"
                    ) : form.distributionMode === "once_api" ? (
                      "Submit release"
                    ) : (
                      `Continue to K${form.releaseType === "ep" ? 200 : form.releaseType === "album" ? 500 : manualPriceZmw} payment`
                    )}
                  </Button>
                )}
              </div>

              {!isEditMode && unfinishedDrafts.length > 0 && (
                <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>Saved drafts:</span>
                    {unfinishedDrafts.slice(0, 3).map((d) => (
                      <span key={d.id} className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => hydrateFromDraftRecord(d)}
                          className={`underline-offset-4 hover:underline ${
                            localDraftId === d.id ? "text-black dark:text-white font-semibold" : "text-black dark:text-white"
                          }`}
                        >
                          {d.title || "Untitled Draft"}
                        </button>
                        {["draft", "pending_submission"].includes(d.status) && (
                          <button
                            type="button"
                            aria-label={`Delete draft ${d.title || "Untitled"}`}
                            onClick={async () => {
                              await onceApi.deleteDraft(d.id).catch(() => {});
                              setUnfinishedDrafts((prev) => prev.filter((item) => item.id !== d.id));
                              if (localDraftId === d.id) setLocalDraftId(undefined);
                            }}
                            className="text-neutral-500 hover:text-destructive"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => saveDraftNow(false)}
                    className="text-black dark:text-white hover:underline font-medium"
                  >
                    {autoSaveStatus === "saving" ? "Saving..." : "Save progress"}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
    </ArtistWorkspaceLayout>
  );
}