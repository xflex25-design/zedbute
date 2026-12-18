import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { neon, type AuthUser } from "@/integrations/neon/client";
import { uploadFileToR2 } from "@/lib/r2Upload";
import { ArtistWorkspaceLayout } from "@/components/ArtistWorkspaceLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { savePendingReleasePayload } from "@/lib/pendingReleaseStorage";
import { markReleasePending, submitMusicRelease } from "@/services/releaseSubmission";
import { onceApi } from "@/services/onceApi";
import { Loader2, Upload, Calendar as CalendarIcon, Plus, Minus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { format, addWeeks } from "date-fns";
import { cn } from "@/lib/utils";
import { Progress } from "@/components/ui/progress";
import { FormProgress } from "@/components/FormProgress";

const LANGUAGES = [
  "English",
  "Bemba",
  "Nyanja",
  "Tonga",
  "Lozi",
  "Lunda",
  "Kaonde",
  "Luvale",
];

const GENRES = [
  "Afrobeat",
  "Gospel",
  "Hip Hop",
  "R&B",
  "Pop",
  "Reggae",
  "Traditional",
  "Dance",
  "Rock",
  "Jazz",
];

const ALBUM_PRICE = 500;
const FREE_UPLOAD_MODE = true;
const ALBUM_MIN_TRACKS = 7;
const ALBUM_MAX_TRACKS = 30;
const MAX_AUDIO_FILE_SIZE = 50 * 1024 * 1024;
const MAX_COVER_FILE_SIZE = 10 * 1024 * 1024;
const UPLOAD_TIMEOUT = 5 * 60 * 1000;

const withTimeout = (promise: Promise<any>, timeoutMs: number, label: string): Promise<any> => {
  return Promise.race([
    promise,
      new Promise<any>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s. Please check your connection and try again.`)), timeoutMs)
    )
  ]);
};

interface Track {
  id: string;
  title: string;
  file: File | null;
  trackNumber: number;
}

const UploadAlbum = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>([]);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [audioUploadProgress, setAudioUploadProgress] = useState(0);
  const [uploadingTrackIndex, setUploadingTrackIndex] = useState<number | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [validatingImage, setValidatingImage] = useState(false);
  const [showReattachPrompt, setShowReattachPrompt] = useState(false);
  const [previousFileName, setPreviousFileName] = useState<string | null>(null);
  const coverScrollRef = useRef<HTMLDivElement>(null);
  const coverArtRef = useRef<HTMLInputElement>(null);
  const audioFileRefs = useRef<(HTMLInputElement | null)[]>([]);

  const progressIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const [formData, setFormData] = useState({
    title: "",
    artistName: "",
    producerName: "",
    legalName: "",
    genre: "",
    releaseDate: addWeeks(new Date(), 2) as Date | undefined,
    coverArt: null as File | null,
    rightsConfirmed: false,
  });

  const [tracks, setTracks] = useState<Track[]>([
    { id: "1", title: "", file: null, trackNumber: 1 },
    { id: "2", title: "", file: null, trackNumber: 2 },
    { id: "3", title: "", file: null, trackNumber: 3 },
    { id: "4", title: "", file: null, trackNumber: 4 },
    { id: "5", title: "", file: null, trackNumber: 5 },
    { id: "6", title: "", file: null, trackNumber: 6 },
    { id: "7", title: "", file: null, trackNumber: 7 },
  ]);

  useEffect(() => {
    return () => {
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
      }
      if (imagePreview) {
        URL.revokeObjectURL(imagePreview);
      }
    };
  }, [imagePreview]);

  useEffect(() => {
    const pendingPayment = sessionStorage.getItem("pendingReleasePayment");
    const savedCoverName = sessionStorage.getItem("pendingCoverArtName");

    if (pendingPayment === "completed") {
      sessionStorage.removeItem("pendingReleasePayment");
      if (savedCoverName) {
        setShowReattachPrompt(true);
        setPreviousFileName(savedCoverName);
        toast({
          title: "Re-attach your cover art",
          description: "Please re-upload your cover art and audio files to complete your album.",
          variant: "default",
        });
        setTimeout(() => {
          coverScrollRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 100);
      }
    }
  }, [toast]);

  const checkUser = useCallback(async () => {
    try {
      const { data } = await neon.auth.getUser();
      setUser(data?.user ?? null);
    } catch {
      setUser(null);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    checkUser();
  }, [checkUser]);

  const validateImage = (file: File): Promise<boolean> => {
    return new Promise((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const isValid = img.width >= 1000 && img.height >= 1000 && img.width === img.height;
        URL.revokeObjectURL(url);
        if (!isValid) {
          toast({
            title: "Invalid Image Dimensions",
            description: "Cover art should be a square image at least 1000x1000 pixels.",
            variant: "destructive",
          });
        }
        resolve(isValid);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        toast({
          title: "Image Load Error",
          description: "Could not load the image. Please try a different file.",
          variant: "destructive",
        });
        resolve(false);
      };
      img.src = url;
    });
  };

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast({
        title: "Invalid File Type",
        description: "Please upload an image file",
        variant: "destructive",
      });
      e.target.value = "";
      return;
    }

    if (file.size > MAX_COVER_FILE_SIZE) {
      toast({
        title: "File Too Large",
        description: `Cover art must be under ${MAX_COVER_FILE_SIZE / 1024 / 1024}MB.`,
        variant: "destructive",
      });
      e.target.value = "";
      return;
    }

    setValidatingImage(true);
    const isValid = await validateImage(file);
    setValidatingImage(false);

    if (isValid) {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
      setFormData({ ...formData, coverArt: file });
      setImagePreview(URL.createObjectURL(file));
      sessionStorage.setItem("pendingCoverArtName", file.name);
    } else {
      e.target.value = "";
    }
  };

  const handleTrackTitleChange = (id: string, title: string) => {
    setTracks(tracks.map(track =>
      track.id === id ? { ...track, title } : track
    ));
  };

  const handleTrackAudioChange = (index: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("audio/")) {
      toast({
        title: "Invalid File Type",
        description: "Please upload an audio file (MP3, WAV, etc.)",
        variant: "destructive",
      });
      e.target.value = "";
      return;
    }

    if (file.size > MAX_AUDIO_FILE_SIZE) {
      toast({
        title: "File Too Large",
        description: `Audio file must be under ${MAX_AUDIO_FILE_SIZE / 1024 / 1024}MB.`,
        variant: "destructive",
      });
      e.target.value = "";
      return;
    }

    setTracks(tracks.map((track, i) =>
      i === index ? { ...track, file } : track
    ));
  };

  const addTrack = () => {
    if (tracks.length >= ALBUM_MAX_TRACKS) {
      toast({
        title: "Maximum Tracks Reached",
        description: `Albums are limited to ${ALBUM_MAX_TRACKS} tracks`,
        variant: "destructive",
      });
      return;
    }
    const newTrack: Track = {
      id: Date.now().toString(),
      title: "",
      file: null,
      trackNumber: tracks.length + 1
    };
    setTracks([...tracks, newTrack]);
  };

  const removeTrack = (id: string) => {
    if (tracks.length <= ALBUM_MIN_TRACKS) {
      toast({
        title: "Minimum Tracks Required",
        description: `Albums require at least ${ALBUM_MIN_TRACKS} tracks`,
        variant: "destructive",
      });
      return;
    }
    setTracks(tracks.filter(track => track.id !== id).map((track, index) => ({
      ...track,
      trackNumber: index + 1
    })));
  };

  const handleLanguageToggle = (language: string) => {
    setSelectedLanguages((prev) =>
      prev.includes(language)
        ? prev.filter((l) => l !== language)
        : [...prev, language]
    );
  };

  const validateTracks = (): boolean => {
    const tracksWithFiles = tracks.filter(t => t.file);
    if (tracksWithFiles.length < ALBUM_MIN_TRACKS) {
      toast({
        title: "Insufficient Tracks",
        description: `Albums require a minimum of ${ALBUM_MIN_TRACKS} tracks. Please add more audio files.`,
        variant: "destructive",
      });
      return false;
    }
    if (tracksWithFiles.length > ALBUM_MAX_TRACKS) {
      toast({
        title: "Too Many Tracks",
        description: `Albums are limited to a maximum of ${ALBUM_MAX_TRACKS} tracks.`,
        variant: "destructive",
      });
      return false;
    }
    for (const track of tracks) {
      if (!track.title.trim() && track.file) {
        toast({
          title: "Missing Track Title",
          description: `Please enter a title for track ${track.trackNumber}`,
          variant: "destructive",
        });
        return false;
      }
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.title.trim()) {
      toast({
        title: "Missing Title",
        description: "Please enter an album title",
        variant: "destructive",
      });
      return;
    }

    if (!formData.artistName.trim()) {
      toast({
        title: "Missing Artist Name",
        description: "Please enter the artist name",
        variant: "destructive",
      });
      return;
    }

    if (selectedLanguages.length === 0) {
      toast({
        title: "No Language Selected",
        description: "Please select at least one language",
        variant: "destructive",
      });
      return;
    }

    if (!formData.genre) {
      toast({
        title: "No Genre Selected",
        description: "Please select a genre",
        variant: "destructive",
      });
      return;
    }

    if (!validateTracks()) return;

    if (!formData.coverArt) {
      toast({
        title: "No Cover Art",
          description: "Please upload cover art (square, at least 1000x1000 pixels)",
        variant: "destructive",
      });
      return;
    }

    if (!formData.releaseDate) {
      toast({
        title: "Missing Release Date",
        description: "Please pick a release date",
        variant: "destructive",
      });
      return;
    }

    if (!formData.rightsConfirmed) {
      toast({
        title: "Rights Confirmation Required",
        description: "You must confirm that you own the rights to this music",
        variant: "destructive",
      });
      return;
    }

    if (!user) {
      toast({
        title: "Sign in required",
        description: "Please sign in or create an account to finalize and submit your album.",
      });
      navigate("/auth?redirect=/upload-album");
      return;
    }

    setLoading(true);
    setIsUploading(true);
    setUploadProgress(0);

    try {
      const { publicUrl } = await withTimeout(
        uploadFileToR2(
          {
            folder: "cover-art",
            file: formData.coverArt,
          },
          (pct) => setUploadProgress(Math.round((pct / 100) * 20))
        ),
        UPLOAD_TIMEOUT,
        "Cover art upload"
      );

      setUploadProgress(20);

      const trackUrls: { title: string; url: string; trackNumber: number }[] = [];
      const activeTracksCount = tracks.filter((t) => t.file).length;
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i];
        if (!track.file) continue;

        setUploadingTrackIndex(i);
        setAudioUploadProgress(0);

        const { publicUrl: trackUrl } = await withTimeout(
          uploadFileToR2(
            {
              folder: "audio-files",
              file: track.file,
            },
            (pct) => setAudioUploadProgress(pct)
          ),
          UPLOAD_TIMEOUT,
          "Audio upload"
        );

        setAudioUploadProgress(100);
        trackUrls.push({ title: track.title, url: trackUrl, trackNumber: track.trackNumber });

        const progressPerTrack = 60 / activeTracksCount;
        setUploadProgress(20 + (trackUrls.length * progressPerTrack));
      }

      if (FREE_UPLOAD_MODE) {
        const created = await submitMusicRelease({
          title: formData.title,
          artistName: formData.artistName,
          producerName: formData.producerName || undefined,
          legalName: formData.legalName || undefined,
          language: selectedLanguages,
          releaseType: "album",
          genre: formData.genre,
          releaseDate: format(formData.releaseDate, "yyyy-MM-dd"),
          coverArtUrl: publicUrl,
          rightsConfirmed: formData.rightsConfirmed,
          tracks: trackUrls.map((t) => ({
            title: t.title,
            audioUrl: t.url,
          })),
        });

        await markReleasePending(created.id);

        await onceApi
          .createNotification({
            title: `Album Submitted: ${formData.title.trim()}`,
            message:
              "Your album has been submitted for free and is now pending review. Distribution will be completed within 2 weeks.",
            type: "release_submitted",
            metadata: { releaseId: created.id, releaseType: "album", freeUpload: true },
          })
          .catch(() => {});

        setUploadProgress(100);

        toast({
          title: "Album Submitted!",
          description: "Your album is now pending review and will be distributed within 2 weeks.",
        });

        navigate("/release-success?free=1");
        return;
      }

      const pendingId = savePendingReleasePayload({
        title: formData.title,
        artistName: formData.artistName,
        producerName: formData.producerName || undefined,
        legalName: formData.legalName || undefined,
        language: selectedLanguages,
        releaseType: "album",
        genre: formData.genre,
        releaseDate: format(formData.releaseDate, "yyyy-MM-dd"),
        coverArtUrl: publicUrl,
        rightsConfirmed: formData.rightsConfirmed,
        tracks: trackUrls.map((t) => ({
          title: t.title,
          audioUrl: t.url,
        })),
      });

      setUploadProgress(100);

      toast({
        title: "Album Ready for Checkout",
        description: "Complete payment to store and submit your album.",
      });

      sessionStorage.setItem("pendingReleasePayment", "started");

      navigate(`/payment?type=album&pendingId=${encodeURIComponent(pendingId)}&amount=${ALBUM_PRICE}`);

    } catch (error) {
      console.error("Error submitting album:", error);
      const message = error instanceof Error ? error.message : "An error occurred while submitting your album";
      toast({
        title: "Submission Failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
      setIsUploading(false);
      setUploadProgress(0);
      setAudioUploadProgress(0);
      setUploadingTrackIndex(null);
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
        progressIntervalRef.current = null;
      }
    }
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-neutral-950 text-black dark:text-white">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  const uploadedTracksCount = tracks.filter(t => t.file).length;

  return (
    <ArtistWorkspaceLayout activeRoute="new-release" breadcrumb="Music > Upload Album" maxWidthClass="max-w-3xl">
      <div className="space-y-8">
          <div className="space-y-1.5 pb-4 border-b border-neutral-200 dark:border-neutral-800">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-black dark:text-white">
              Upload Album
            </h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-400 max-w-xl">
              {FREE_UPLOAD_MODE
                ? `Submit ${ALBUM_MIN_TRACKS} to ${ALBUM_MAX_TRACKS} tracks for global distribution. Free upload — no payment required right now.`
                : `Submit ${ALBUM_MIN_TRACKS} to ${ALBUM_MAX_TRACKS} tracks for global distribution. One-time K${ALBUM_PRICE} fee upon checkout.`}
            </p>
          </div>

          {!user && (
            <div className="p-4 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-sm">
              <div>
                <p className="font-semibold text-black dark:text-white">Drafting as guest</p>
                <p className="text-neutral-600 dark:text-neutral-400 text-xs">
                  {FREE_UPLOAD_MODE
                    ? "Fill out your album details. You can sign in anytime or right before submitting."
                    : "Fill out your album details. You can sign in anytime or right before payment."}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="shrink-0 rounded-md border-black dark:border-white text-black dark:text-white"
                onClick={() => navigate("/auth?redirect=/upload-album")}
              >
                Sign In
              </Button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            <Card className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
              <CardContent className="p-6 sm:p-8 space-y-8">
                <FormProgress
                  steps={[
                    { label: "Title", completed: formData.title.trim().length > 0 },
                    { label: "Language", completed: selectedLanguages.length > 0 },
                    { label: "Tracks", completed: uploadedTracksCount >= ALBUM_MIN_TRACKS },
                    { label: "Genre", completed: !!formData.genre },
                    { label: "Release Date", completed: !!formData.releaseDate },
                    { label: "Cover Art", completed: !!formData.coverArt },
                    { label: "Rights Confirmed", completed: formData.rightsConfirmed },
                  ]}
                />

                <Separator />

                {/* Section 1: Artist & Release Details */}
                <div className="space-y-5">
                  <div className="space-y-1">
                    <h2 className="text-lg font-semibold tracking-tight">Album details</h2>
                    <p className="text-sm text-muted-foreground">
                      Enter your artist credits, genre, and target release date.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <Label htmlFor="artistName">Artist Name *</Label>
                      <Input
                        id="artistName"
                        value={formData.artistName}
                        onChange={(e) => setFormData({ ...formData, artistName: e.target.value })}
                        placeholder="Artist or band name"
                        required
                        maxLength={100}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="title">Album Title *</Label>
                      <Input
                        id="title"
                        value={formData.title}
                        onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                        placeholder="Enter your album title"
                        required
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="producerName">Producer Name</Label>
                      <Input
                        id="producerName"
                        value={formData.producerName}
                        onChange={(e) => setFormData({ ...formData, producerName: e.target.value })}
                        placeholder="Optional producer name"
                        maxLength={100}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="legalName">Full Legal Name</Label>
                      <Input
                        id="legalName"
                        value={formData.legalName}
                        onChange={(e) => setFormData({ ...formData, legalName: e.target.value })}
                        placeholder="For royalty payouts"
                        maxLength={150}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="genre">Genre *</Label>
                      <Select
                        value={formData.genre}
                        onValueChange={(value) => setFormData({ ...formData, genre: value })}
                      >
                        <SelectTrigger id="genre">
                          <SelectValue placeholder="Select a genre" />
                        </SelectTrigger>
                        <SelectContent>
                          {GENRES.map((genre) => (
                            <SelectItem key={genre} value={genre}>
                              {genre}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label>Release Date *</Label>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            className={cn(
                              "w-full justify-start text-left font-normal",
                              !formData.releaseDate && "text-muted-foreground"
                            )}
                          >
                            <CalendarIcon className="h-4 w-4" />
                            {formData.releaseDate ? format(formData.releaseDate, "PPP") : <span>Pick a release date</span>}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar
                            mode="single"
                            selected={formData.releaseDate}
                            onSelect={(date) => setFormData({ ...formData, releaseDate: date })}
                            disabled={(date) => date < addWeeks(new Date(), 2)}
                            initialFocus
                            className={cn("p-3 pointer-events-auto")}
                          />
                        </PopoverContent>
                      </Popover>
                      {formData.releaseDate && (
                        <p className="text-xs text-muted-foreground">
                          Estimated live date: {format(addWeeks(formData.releaseDate, 2), "PPP")}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <Separator />

                {/* Section 2: Languages */}
                <div className="space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-lg font-semibold tracking-tight">Languages *</h2>
                    <p className="text-sm text-muted-foreground">
                      Select all languages featured on this album.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {LANGUAGES.map((language) => (
                      <label
                        key={language}
                        htmlFor={language}
                        className="flex items-center space-x-2 rounded-md border border-border px-3 py-2.5 cursor-pointer hover:bg-muted/40 transition-colors"
                      >
                        <Checkbox
                          id={language}
                          checked={selectedLanguages.includes(language)}
                          onCheckedChange={() => handleLanguageToggle(language)}
                        />
                        <span className="text-sm font-normal">{language}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <Separator />

                {/* Section 3: Tracklist */}
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-1">
                      <h2 className="text-lg font-semibold tracking-tight">
                        Tracklist * ({uploadedTracksCount} of {tracks.length})
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        Attach {ALBUM_MIN_TRACKS} to {ALBUM_MAX_TRACKS} audio files.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={addTrack}
                        disabled={tracks.length >= ALBUM_MAX_TRACKS}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => removeTrack(tracks[tracks.length - 1].id)}
                        disabled={tracks.length <= ALBUM_MIN_TRACKS}
                      >
                        <Minus className="h-3.5 w-3.5" />
                        Remove
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-4">
                    {tracks.map((track, index) => (
                      <div key={track.id} className="rounded-md border border-neutral-200 dark:border-neutral-800 p-4 space-y-3 bg-neutral-50 dark:bg-neutral-900">
                        <div className="flex items-center justify-between gap-2">
                          <Label className="text-xs font-medium text-muted-foreground">
                            Track {track.trackNumber}
                          </Label>
                          {track.file && (
                            <span className="text-xs text-muted-foreground">
                              {(track.file.size / 1024 / 1024).toFixed(2)} MB
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                          <Input
                            value={track.title}
                            onChange={(e) => handleTrackTitleChange(track.id, e.target.value)}
                            placeholder={`Track ${track.trackNumber} title`}
                            maxLength={100}
                          />
                          <div className="flex items-center gap-2">
                            {track.file ? (
                              <>
                                <span className="text-xs text-foreground truncate flex-1 border border-border rounded-md h-10 px-3 flex items-center bg-muted/30">
                                  {track.file.name}
                                </span>
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={() => {
                                    setTracks(tracks.map((t, i) =>
                                      i === index ? { ...t, file: null } : t
                                    ));
                                    if (audioFileRefs.current[index]) {
                                      audioFileRefs.current[index]!.value = "";
                                    }
                                  }}
                                >
                                  Remove
                                </Button>
                              </>
                            ) : (
                              <Button type="button" variant="outline" className="flex-1 w-full" asChild>
                                <label htmlFor={`track-audio-${index}`} className="cursor-pointer">
                                  <Upload className="h-4 w-4 text-muted-foreground" />
                                  Upload audio file
                                </label>
                              </Button>
                            )}
                            <Input
                              id={`track-audio-${index}`}
                              type="file"
                              accept="audio/*"
                              onChange={(e) => handleTrackAudioChange(index, e)}
                              className="hidden"
                              ref={el => audioFileRefs.current[index] = el}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <Separator />

                {/* Section 4: Cover Artwork matching Screenshot 2 */}
                <div className="space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-xl font-bold tracking-tight text-foreground">Cover art *</h2>
                    <p className="text-xs text-neutral-500">
                      Upload high-resolution square artwork for your release.
                    </p>
                  </div>
                  <div
                    ref={coverScrollRef}
                    onClick={() => !loading && coverArtRef.current?.click()}
                    className={cn(
                      "rounded-md border-2 border-dashed p-8 sm:p-12 text-center transition-colors cursor-pointer",
                      imagePreview
                        ? "border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900"
                        : "border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white hover:bg-neutral-50 dark:hover:bg-neutral-900"
                    )}
                  >
                    {imagePreview ? (
                      <div className="space-y-4" onClick={(e) => e.stopPropagation()}>
                        <img
                          src={imagePreview}
                          alt="Cover preview"
                          className="mx-auto w-48 h-48 sm:w-56 sm:h-56 object-cover rounded-md border border-neutral-200 dark:border-neutral-800"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setImagePreview(null);
                            setFormData({ ...formData, coverArt: null });
                            sessionStorage.removeItem("pendingCoverArtName");
                            if (coverArtRef.current) coverArtRef.current.value = "";
                          }}
                          className="rounded-md border-neutral-300 dark:border-neutral-700"
                        >
                          Replace artwork
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-4 py-4">
                        {showReattachPrompt && previousFileName && (
                          <p className="text-xs text-black dark:text-white font-medium">
                            Please re-attach: {previousFileName}
                          </p>
                        )}
                        <div className="mx-auto h-12 w-12 rounded-md bg-black text-white dark:bg-white dark:text-black flex items-center justify-center">
                          <Upload className="h-6 w-6" strokeWidth={1.75} />
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-black dark:text-white">
                            Select the image file
                          </p>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400">or</p>
                          <p className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                            drag it here
                          </p>
                        </div>
                      </div>
                    )}
                    <Input
                      id="coverArt"
                      type="file"
                      accept="image/*"
                      onChange={handleImageChange}
                      className="hidden"
                      ref={coverArtRef}
                      disabled={validatingImage}
                    />
                  </div>

                  {/* Image file requirements matching Screenshot 2 */}
                  <div className="pt-2 text-xs space-y-1.5 text-neutral-600 dark:text-neutral-400">
                    <p className="font-semibold text-sm text-foreground">Image file requirements</p>
                    <p>Format: JPEG, TIFF or PNG</p>
                    <p>Aspect ratio: Square (1:1)</p>
                    <p>Minimum resolution: 3000x3000 px</p>
                    <p>Maximum resolution: 5000x5000 px</p>
                    <p>Color space: RGB, 24-bit</p>
                    <p>Max file size: 36 MB</p>
                  </div>

                  {validatingImage && (
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Validating image dimensions...
                    </p>
                  )}
                </div>

                <Separator />

                {/* Section 5: Rights Confirmation */}
                <div className="space-y-4">
                  <div className="flex items-start space-x-3 rounded-md border border-neutral-200 dark:border-neutral-800 p-4">
                    <Checkbox
                      id="rights"
                      checked={formData.rightsConfirmed}
                      onCheckedChange={(checked) =>
                        setFormData({ ...formData, rightsConfirmed: checked as boolean })
                      }
                    />
                    <div className="space-y-1">
                      <Label htmlFor="rights" className="cursor-pointer font-medium text-sm">
                        I own the rights to this music *
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        By checking this box, you confirm that you have all necessary rights,
                        licenses, and permissions to distribute this music.
                      </p>
                    </div>
                  </div>

                  {isUploading && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">
                          {uploadingTrackIndex !== null
                            ? `Uploading track ${uploadingTrackIndex + 1} (${audioUploadProgress}%)`
                            : "Uploading..."}
                        </span>
                        <span className="font-medium">{Math.round(uploadProgress)}%</span>
                      </div>
                      <Progress value={uploadProgress} className="h-1.5" />
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <div className="flex items-center justify-between gap-4">
              <Button type="button" variant="outline" onClick={() => navigate("/dashboard")}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={loading || validatingImage}
                className="bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-neutral-200 px-6 font-semibold"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving Album...
                  </>
                ) : validatingImage ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Validating image...
                  </>
                ) : FREE_UPLOAD_MODE ? (
                  "Submit Album (Free)"
                ) : (
                  `Save & Pay K${ALBUM_PRICE}`
                )}
              </Button>
            </div>
          </form>
        </div>
    </ArtistWorkspaceLayout>
  );
};

export default UploadAlbum;
