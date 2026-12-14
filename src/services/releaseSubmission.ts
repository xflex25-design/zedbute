import { neon } from "@/integrations/neon/client";
import { callAuthenticatedApi } from "@/lib/r2Upload";

export interface SubmitReleasePayload {
  releaseId?: string;
  title: string;
  artistName: string;
  producerName?: string;
  legalName?: string;
  language?: string[];
  releaseType: "single" | "ep" | "album";
  genre: string;
  releaseDate?: string;
  coverArtUrl?: string;
  audioUrl?: string;
  rightsConfirmed: boolean;
  tracks?: Array<{
    id?: string;
    title: string;
    audioUrl?: string;
    durationSeconds?: number | null;
  }>;
}

export interface SubmittedReleaseResult {
  id: string;
  title: string;
  artist_name: string;
  status: string;
}

export async function submitMusicRelease(
  payload: SubmitReleasePayload
): Promise<SubmittedReleaseResult> {
  let serverErr: any = null;

  // First attempt via authenticated server route (/api/releases/submit)
  // This uses the server-side PostgreSQL connection which bypasses PostgREST RLS restrictions
  try {
    const res = await callAuthenticatedApi<{
      success: boolean;
      release: SubmittedReleaseResult;
    }>("/api/releases/submit", payload as unknown as Record<string, unknown>);

    if (res?.release?.id) {
      return res.release;
    }
  } catch (err: any) {
    serverErr = err;
    const status = Number(err?.status || 0);
    const msg = String(err?.message || "");
    const isRouteUnavailable =
      status === 0 ||
      status === 503 ||
      (status === 404 && msg.toLowerCase().includes("api route not found"));

    if (!isRouteUnavailable && (status === 400 || status === 401 || status === 403 || status === 404)) {
      throw err;
    }

    console.warn(
      "[Release Submission] Server route failed, falling back to direct neon query:",
      msg || err
    );
  }

  // Fallback: direct Neon client mutation
  const {
    data: { user },
  } = await neon.auth.getUser();
  if (!user) {
    throw new Error("You must be signed in to submit a release.");
  }

  if (payload.releaseId) {
    const { error: updErr } = await neon
      .from("music_releases")
      .update({
        title: payload.title.trim(),
        artist_name: payload.artistName.trim(),
        producer_name: payload.producerName || null,
        legal_name: payload.legalName || null,
        language: payload.language || ["English"],
        genre: payload.genre,
        release_date: payload.releaseDate || null,
        cover_art_url: payload.coverArtUrl || null,
        audio_url: payload.audioUrl || null,
        rights_confirmed: payload.rightsConfirmed,
        updated_at: new Date().toISOString(),
      })
      .eq("id", payload.releaseId)
      .eq("user_id", user.id);

    if (updErr) throw serverErr || updErr;

    if (payload.tracks && payload.tracks.length > 0) {
      for (let i = 0; i < payload.tracks.length; i++) {
        const tr = payload.tracks[i];
        if (tr.id) {
          await neon
            .from("release_tracks")
            .update({
              title: tr.title,
              audio_url: tr.audioUrl,
              duration_seconds: tr.durationSeconds || null,
            })
            .eq("id", tr.id)
            .eq("release_id", payload.releaseId)
            .catch(() => {});
        }
      }
    }

    return {
      id: payload.releaseId,
      title: payload.title,
      artist_name: payload.artistName,
      status: "unpaid",
    };
  }

  const { data: inserted, error: insertErr } = await neon
    .from("music_releases")
    .insert({
      user_id: user.id,
      title: payload.title.trim(),
      artist_name: payload.artistName.trim(),
      producer_name: payload.producerName || null,
      legal_name: payload.legalName || null,
      language: payload.language || ["English"],
      release_type: payload.releaseType,
      genre: payload.genre,
      release_date: payload.releaseDate || null,
      cover_art_url: payload.coverArtUrl || null,
      audio_url: payload.audioUrl || null,
      rights_confirmed: payload.rightsConfirmed,
      status: "unpaid",
      upload_progress: 0,
    })
    .select("id, title, artist_name, status")
    .single();

  if (insertErr || !inserted) {
    throw insertErr || serverErr || new Error("Failed to create music release record");
  }

  if (payload.tracks && payload.tracks.length > 0) {
    await neon
      .from("release_tracks")
      .insert(
        payload.tracks.map((tr, idx) => ({
          release_id: inserted.id,
          track_number: idx + 1,
          title: tr.title,
          audio_url: tr.audioUrl,
          duration_seconds: tr.durationSeconds || null,
        }))
      )
      .catch(() => {});
  }

  return inserted;
}
