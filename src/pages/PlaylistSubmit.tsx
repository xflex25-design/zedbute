import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { neon } from "@/integrations/neon/client";
import { ArtistWorkspaceLayout } from "@/components/ArtistWorkspaceLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { Loader2, ListMusic, Send, Music2, Smartphone } from "lucide-react";

interface Playlist {
  id: string;
  name: string;
  genre: string | null;
  submission_fee: number;
  cover_image: string | null;
}

const ZMK_TO_USD_RATE = 25;

const isValidUrl = (value: string) => {
  try {
    const u = new URL(value.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
};

const PaymentBadges = () => (
  <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-neutral-200 dark:border-neutral-800">
    <span className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">Pay with:</span>
    <span className="inline-flex items-center gap-1 text-xs bg-white dark:bg-neutral-950 text-black dark:text-white border border-neutral-200 dark:border-neutral-800 rounded-md px-2 py-0.5 font-semibold">
      <Smartphone className="h-3 w-3" /> Airtel Money
    </span>
    <span className="inline-flex items-center gap-1 text-xs bg-white dark:bg-neutral-950 text-black dark:text-white border border-neutral-200 dark:border-neutral-800 rounded-md px-2 py-0.5 font-semibold">
      <Smartphone className="h-3 w-3" /> MTN MoMo
    </span>
  </div>
);

const PlaylistSubmit = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [searchParams] = useSearchParams();
  const presetPlaylist = searchParams.get("playlist");

  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selected, setSelected] = useState<string[]>(
    presetPlaylist ? [presetPlaylist] : []
  );
  const [songTitle, setSongTitle] = useState("");
  const [artistName, setArtistName] = useState("");
  const [releaseLink, setReleaseLink] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    const { data: { session } } = await neon.auth.getSession();
    const [playlistsRes, profileRes] = await Promise.all([
      (neon as any)
        .from("playlists")
        .select("id, name, genre, submission_fee, cover_image")
        .eq("is_active", true)
        .order("created_at", { ascending: true }),
      session?.user
        ? neon
            .from("profiles")
            .select("artist_name, full_name")
            .eq("id", session.user.id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    if (playlistsRes.error) {
      toast({
        title: "Failed to load playlists",
        description: playlistsRes.error.message,
        variant: "destructive",
      });
    } else {
      setPlaylists(playlistsRes.data || []);
    }
    if (profileRes.data) {
      setArtistName(
        profileRes.data.artist_name || profileRes.data.full_name || ""
      );
    }
    setLoading(false);
  }

  const toggle = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const total = playlists
    .filter((p) => selected.includes(p.id))
    .reduce((sum, p) => sum + Number(p.submission_fee || 0), 0);

  async function handleSubmit() {
    if (!songTitle.trim()) {
      toast({ title: "Song title required", variant: "destructive" });
      return;
    }
    if (!artistName.trim()) {
      toast({ title: "Artist name required", variant: "destructive" });
      return;
    }
    if (!isValidUrl(releaseLink)) {
      toast({
        title: "Valid release link required",
        description: "Enter a full URL (https://...).",
        variant: "destructive",
      });
      return;
    }
    if (selected.length === 0) {
      toast({
        title: "Select at least one playlist",
        variant: "destructive",
      });
      return;
    }

    const {
      data: { session },
    } = await neon.auth.getSession();
    if (!session?.user) {
      navigate("/auth");
      return;
    }

    setSubmitting(true);
    try {
      const batchId = crypto.randomUUID();
      const rows = selected.map((playlistId) => ({
        artist_id: session.user.id,
        playlist_id: playlistId,
        song_title: songTitle.trim(),
        artist_name: artistName.trim(),
        release_link: releaseLink.trim(),
        curator_message: message.trim() || null,
        payment_batch_id: batchId,
        payment_status: "pending_payment",
        review_status: "pending_review",
      }));

      const { error } = await (neon as any)
        .from("playlist_submissions")
        .insert(rows);

      if (error) throw error;

      navigate(
        `/payment?type=playlist-submission&batchId=${batchId}&amount=${total}`
      );
    } catch (err: any) {
      toast({
        title: "Submission failed",
        description: err?.message ?? "Could not save your submission.",
        variant: "destructive",
      });
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-white dark:bg-neutral-950 text-black dark:text-white flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <ArtistWorkspaceLayout activeRoute="playlists" breadcrumb="Music > Submit to Playlist" maxWidthClass="max-w-2xl">
      <div>
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight mb-2 flex items-center gap-2">
            <ListMusic className="h-7 w-7" />
            Submit to Playlist
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Send your song to one or more ZedBute playlists. You'll pay the
            combined submission fee securely, then our curators review it.
          </p>
        </div>

        <div className="rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 p-5 sm:p-8 space-y-5">
          <div className="space-y-2">
            <Label className="text-sm font-semibold">
              Song Title <span>*</span>
            </Label>
            <Input
              value={songTitle}
              onChange={(e) => setSongTitle(e.target.value)}
              placeholder="e.g. Summer Vibes"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-sm font-semibold">
              Artist Name <span>*</span>
            </Label>
            <Input
              value={artistName}
              onChange={(e) => setArtistName(e.target.value)}
              placeholder="Your artist name"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-sm font-semibold">
              Release Link (Boomplay) <span>*</span>
            </Label>
            <Input
              type="url"
              value={releaseLink}
              onChange={(e) => setReleaseLink(e.target.value)}
              placeholder="https://boomplay.com/..."
            />
          </div>

          <div className="space-y-3">
            <Label className="text-sm font-semibold">
              Select Playlist(s) <span>*</span>
            </Label>
            <div className="space-y-2">
              {playlists.length === 0 ? (
                <div className="text-center py-8 rounded-md border border-dashed border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900">
                  <Music2 className="h-8 w-8 text-neutral-400 mx-auto mb-2" />
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">No playlists available right now.</p>
                </div>
              ) : (
                playlists.map((p) => {
                  const isSelected = selected.includes(p.id);
                  return (
                    <label
                      key={p.id}
                      className={`flex items-center gap-3 cursor-pointer rounded-md border p-3 transition-colors ${
                        isSelected
                          ? "border-black dark:border-white bg-neutral-100 dark:bg-neutral-900"
                          : "border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 hover:border-neutral-400"
                      }`}
                    >
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => toggle(p.id)}
                      />
                      {p.cover_image && (
                        <img
                          src={p.cover_image}
                          alt={p.name}
                          className="w-11 h-11 object-cover rounded-md shrink-0 border border-neutral-200 dark:border-neutral-800"
                        />
                      )}
                      <span className="flex-1 text-sm font-medium">
                        {p.name}
                        {p.genre && (
                          <span className="text-neutral-500 dark:text-neutral-400 font-normal">
                            {" "}
                            | {p.genre}
                          </span>
                        )}
                      </span>
                      <span className="text-sm font-bold">
                        K{p.submission_fee} <span className="text-xs text-neutral-500 dark:text-neutral-400">(${(p.submission_fee / ZMK_TO_USD_RATE).toFixed(2)} USD)</span>
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-sm font-semibold">Message to Curator (optional)</Label>
            <Textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Anything you'd like the curator to know"
              rows={3}
              className="resize-none"
            />
          </div>

          {selected.length > 0 && (
            <div className="rounded-md bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-5">
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm text-neutral-500 dark:text-neutral-400">
                  Total ({selected.length} playlist{selected.length > 1 ? "s" : ""})
                </span>
                 <span className="text-3xl font-bold">K{total} <span className="text-base text-neutral-500 dark:text-neutral-400">(${(total / ZMK_TO_USD_RATE).toFixed(2)} USD)</span></span>
              </div>
              <PaymentBadges />
            </div>
          )}

          <Button
            className="w-full h-11 text-base font-semibold rounded-md"
            size="lg"
            disabled={submitting}
            onClick={handleSubmit}
          >
            {submitting ? (
              <>
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                Submitting...
              </>
            ) : (
              <>
                <Send className="mr-2 h-5 w-5" />
                Submit & Continue to Payment
              </>
            )}
          </Button>
        </div>
      </div>
    </ArtistWorkspaceLayout>
  );
};

export default PlaylistSubmit;
