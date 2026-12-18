import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { neon } from "@/integrations/neon/client";
import { ArtistWorkspaceLayout } from "@/components/ArtistWorkspaceLayout";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { ListMusic, Loader2, Send, Music2, Smartphone, CreditCard } from "lucide-react";

interface Playlist {
  id: string;
  name: string;
  genre: string | null;
  submission_fee: number;
  is_active: boolean;
  description: string | null;
  cover_image: string | null;
}

const PaymentBadges = () => (
  <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-white/15">
    <span className="text-xs text-neutral-300 font-medium">Pay with:</span>
    <span className="inline-flex items-center gap-1 text-xs bg-white/10 text-white border border-white/25 rounded-md px-2 py-0.5 font-semibold">
      <Smartphone className="h-3 w-3" /> Airtel Money
    </span>
    <span className="inline-flex items-center gap-1 text-xs bg-white/10 text-white border border-white/25 rounded-md px-2 py-0.5 font-semibold">
      <Smartphone className="h-3 w-3" /> MTN MoMo
    </span>
    <span className="inline-flex items-center gap-1 text-xs bg-white/10 text-white border border-white/25 rounded-md px-2 py-0.5 font-medium">
      <CreditCard className="h-3 w-3" /> Card
    </span>
  </div>
);

const EmptyState = ({ onAction }: { onAction?: () => void }) => (
  <div className="text-center py-16 px-4 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950">
    <div className="inline-flex items-center justify-center w-14 h-14 rounded-md bg-black text-white dark:bg-white dark:text-black mb-4">
      <ListMusic className="h-7 w-7" />
    </div>
    <h3 className="text-xl font-bold mb-2">No playlists available</h3>
    <p className="text-neutral-500 dark:text-neutral-400 max-w-md mx-auto mb-6">
      We're curating new playlists every week. Check back soon or follow us on social media for updates.
    </p>
    {onAction && (
      <Button onClick={onAction} variant="outline" className="rounded-md">
        Refresh
      </Button>
    )}
  </div>
);

const MyPlaylists = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadPlaylists();
  }, []);

  async function loadPlaylists() {
    setLoading(true);
    const { data, error } = await (neon as any)
      .from("playlists")
      .select("id, name, genre, description, submission_fee, cover_image, is_active")
      .eq("is_active", true)
      .order("created_at", { ascending: true });

    if (error) {
      toast({
        title: "Failed to load playlists",
        description: error.message,
        variant: "destructive",
      });
    } else {
      setPlaylists(data || []);
    }
    setLoading(false);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-white dark:bg-neutral-950 text-black dark:text-white flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <ArtistWorkspaceLayout activeRoute="playlists" breadcrumb="Music > My Playlists">
      <div>
        <div className="mb-8">
          <h1 className="text-3xl font-bold tracking-tight mb-2 flex items-center gap-2">
            <ListMusic className="h-7 w-7" />
            Submit to Playlist
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-2xl">
            Get your music featured on ZedBute's curated playlists. Pick a
            playlist, submit your song, and pay securely with Airtel Money, MTN MoMo, or card.
          </p>
        </div>

        {playlists.length === 0 ? (
          <EmptyState onAction={loadPlaylists} />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
            {playlists.map((p) => (
              <div
                key={p.id}
                className="group relative h-[400px] overflow-hidden rounded-md cursor-pointer border border-neutral-200 dark:border-neutral-800 bg-black transition-colors hover:border-black dark:hover:border-white"
                onClick={() => navigate(`/submit-to-playlist?playlist=${p.id}`)}
              >
                {p.cover_image ? (
                  <img
                    src={p.cover_image}
                    alt={p.name}
                    className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                    style={{ zIndex: 0 }}
                    onError={(e) => {
                      console.error("Failed to load playlist cover:", p.cover_image);
                      e.currentTarget.style.display = "none";
                    }}
                  />
                ) : (
                  <div
                    className="absolute inset-0 bg-neutral-900"
                    style={{ zIndex: 0 }}
                  />
                )}
                <div
                  className="absolute inset-0 transition-opacity duration-300 group-hover:opacity-90"
                  style={{
                    zIndex: 1,
                    background:
                      "linear-gradient(to top, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.65) 45%, rgba(0,0,0,0.25) 100%)",
                  }}
                />
                <div
                  className="relative z-10 flex flex-col h-full p-5 sm:p-6"
                  style={{ background: "transparent" }}
                >
                  <div className="flex-1" />
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <div className="w-8 h-8 rounded-md bg-white/15 flex items-center justify-center">
                        <Music2 className="h-4 w-4 text-white" />
                      </div>
                      <h3 className="text-2xl font-bold text-white leading-tight">
                        {p.name}
                      </h3>
                    </div>
                    {p.genre && (
                      <span className="inline-block bg-black/75 text-white border border-white/25 rounded-md px-2.5 py-0.5 text-xs font-semibold mb-2">
                        {p.genre}
                      </span>
                    )}
                    {p.description && (
                      <p className="text-sm text-neutral-200 mt-2 line-clamp-2 leading-relaxed">
                        {p.description}
                      </p>
                    )}
                    <div className="flex items-end justify-between gap-3 mt-4">
                      <div>
                        <p className="text-2xl font-bold text-white">
                          K{p.submission_fee}
                          <span className="text-sm font-normal text-neutral-300 ml-1">
                            fee
                          </span>
                        </p>
                      </div>
                      <Button
                        className="font-semibold rounded-md bg-white text-black hover:bg-neutral-200"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/submit-to-playlist?playlist=${p.id}`);
                        }}
                      >
                        <Send className="h-4 w-4 mr-2" />
                        Submit
                      </Button>
                    </div>
                    <PaymentBadges />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ArtistWorkspaceLayout>
  );
};

export default MyPlaylists;
