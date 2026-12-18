import { neon } from "@/integrations/neon/client";
import { callAuthenticatedApi, callAuthenticatedGet } from "@/lib/r2Upload";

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

function isServerRouteUnavailable(err: any): boolean {
  const status = Number(err?.status || 0);
  const msg = String(err?.message || "").toLowerCase();
  return (
    status === 0 ||
    status === 503 ||
    (status === 404 && msg.includes("api route not found"))
  );
}

function formatReleaseDbError(err: any, fallbackMsg: string): Error {
  const msg = String(err?.message || "");
  if (msg.toLowerCase().includes("permission denied")) {
    return new Error(
      "Database permission denied for table music_releases. Run the Neon SQL GRANT query on music_releases, release_tracks, and profiles (or configure DATABASE_URL on the server)."
    );
  }
  return err instanceof Error ? err : new Error(msg || fallbackMsg);
}

export async function fetchMyMusicReleases<T = any>(userId: string): Promise<{
  data: T[];
  error: Error | null;
}> {
  try {
    const res = await callAuthenticatedGet<{
      success?: boolean;
      releases?: T[];
    }>("/api/releases/mine");

    if (Array.isArray(res?.releases)) {
      return { data: res.releases, error: null };
    }
  } catch (err: any) {
    if (!isServerRouteUnavailable(err)) {
      const status = Number(err?.status || 0);
      if (status === 401 || status === 403) {
        return { data: [], error: formatReleaseDbError(err, "Unauthorized") };
      }
    }
  }

  const { data, error } = await neon
    .from("music_releases")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    return {
      data: [],
      error: formatReleaseDbError(error, "Failed to load releases"),
    };
  }

  return { data: (data ?? []) as T[], error: null };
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
    const isRouteUnavailable = isServerRouteUnavailable(err);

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

  // Ensure profile row exists so foreign key constraint on music_releases.user_id succeeds
  try {
    await neon
      .from("profiles")
      .upsert(
        {
          id: user.id,
          email: user.email ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );
  } catch {
    // Non-fatal if profiles table already exists or has stricter RLS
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

    if (updErr) {
      throw formatReleaseDbError(updErr || serverErr, "Failed to update release");
    }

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
    throw formatReleaseDbError(insertErr || serverErr, "Failed to create music release record");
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

export async function markReleasePending(releaseId: string): Promise<void> {
  try {
    await callAuthenticatedApi<{
      success: boolean;
      release?: { id: string; status: string };
    }>("/api/releases/mark-pending", { releaseId });
    return;
  } catch (err: any) {
    const status = Number(err?.status || 0);
    const msg = String(err?.message || "");
    const isRouteUnavailable = isServerRouteUnavailable(err);

    if (!isRouteUnavailable && (status === 400 || status === 401 || status === 403 || status === 404)) {
      throw err;
    }

    console.warn(
      "[Release Pending] Server route unavailable, falling back to direct neon update:",
      msg || err
    );
  }

  const { error } = await neon
    .from("music_releases")
    .update({
      status: "pending",
      updated_at: new Date().toISOString(),
    })
    .eq("id", releaseId);

  if (error) {
    throw formatReleaseDbError(error, "Failed to update release status");
  }
}
