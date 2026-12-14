import { getNeonSql, isValidUuid } from "../neon";
import { mergeStoreStatuses } from "./store";
import type { ArtistProfile, StoreStatus } from "./types";
import { notifyReleaseStatusChange } from "./notifications";

export async function checkDbWebhookDuplicate(dedupeKey: string): Promise<boolean> {
  const sql = getNeonSql();
  if (!sql || !dedupeKey) return false;

  try {
    const rows = await sql`
      SELECT id
      FROM public.once_webhook_events
      WHERE dedupe_key = ${dedupeKey}
        AND processed = TRUE
      LIMIT 1
    `;
    return rows.length > 0;
  } catch (err) {
    console.warn("[ONCE Neon] Duplicate check query error:", err instanceof Error ? err.message : String(err));
    return false;
  }
}

export async function recordDbWebhookEvent(params: {
  eventType: string;
  onceReleaseId?: string;
  dedupeKey?: string;
  occurredAt?: string;
  processedAt?: string;
  signatureVerified: boolean;
  payload: Record<string, unknown>;
  processed: boolean;
  errorMessage?: string;
}): Promise<{ duplicateConflict: boolean }> {
  const sql = getNeonSql();
  if (!sql) return { duplicateConflict: false };

  try {
    const processedAt = params.processedAt ?? (params.processed ? new Date().toISOString() : null);
    await sql`
      INSERT INTO public.once_webhook_events (
        event_type,
        once_release_id,
        dedupe_key,
        occurred_at,
        processed_at,
        signature_verified,
        payload,
        processed,
        error_message
      ) VALUES (
        ${params.eventType},
        ${params.onceReleaseId ?? null},
        ${params.dedupeKey ?? null},
        ${params.occurredAt ?? null},
        ${processedAt},
        ${params.signatureVerified},
        ${JSON.stringify(params.payload || {})}::jsonb,
        ${params.processed},
        ${params.errorMessage ?? null}
      )
    `;
    return { duplicateConflict: false };
  } catch (err: any) {
    if (err?.code === "23505") {
      return { duplicateConflict: true };
    }
    console.warn("[ONCE Neon] Exception inserting webhook event:", err?.message || err);
    return { duplicateConflict: false };
  }
}

export function mapOnceStatusToZedbuteStatus(onceStatus: string): string {
  const normalized = (onceStatus || "").toLowerCase();
  switch (normalized) {
    case "live":
      return "live";
    case "distributed":
      return "distributed";
    case "delivered":
      return "delivered";
    case "approved":
      return "approved";
    case "processing":
    case "queued":
      return "processing";
    case "under_review":
      return "under_review";
    case "rejected":
    case "failed":
      return "rejected";
    case "taken_down":
      return "taken_down";
    default:
      return normalized || "processing";
  }
}

export async function syncReleaseWebhookUpdateToDb(params: {
  onceReleaseId: string;
  eventType: "release.status_changed" | "release.approved";
  status?: string;
  storeStatuses?: StoreStatus[];
  artistProfiles?: ArtistProfile[];
  upc?: string;
  tracks?: Array<{ isrc?: string; title?: string }>;
  occurredAt?: string;
}): Promise<{ found: boolean; releaseId?: string | null }> {
  const sql = getNeonSql();
  if (!sql) return { found: false };

  try {
    const existingRows = await sql`
      SELECT
        id,
        release_id,
        user_id,
        title,
        status,
        store_statuses,
        artist_profiles,
        metadata,
        upc,
        isrc,
        approved_at,
        distributed_at
      FROM public.once_distribution_releases
      WHERE once_release_id = ${params.onceReleaseId}
      LIMIT 1
    `;

    if (existingRows.length === 0) {
      return { found: false };
    }

    const existing = existingRows[0] as Record<string, any>;
    const now = new Date().toISOString();
    const eventTime = params.occurredAt || now;
    const mergedStores = Array.isArray(params.storeStatuses)
      ? mergeStoreStatuses((existing.store_statuses as StoreStatus[]) || [], params.storeStatuses)
      : (existing.store_statuses as StoreStatus[]) || [];

    const nextStatus =
      params.eventType === "release.approved"
        ? params.status || "approved"
        : params.status || String(existing.status || "processing");

    const existingMetadata = (existing.metadata as Record<string, unknown>) || {};
    const updatedMetadata = params.tracks
      ? { ...existingMetadata, approvedTracks: params.tracks }
      : existingMetadata;

    const nextProfiles =
      Array.isArray(params.artistProfiles) && params.artistProfiles.length > 0
        ? params.artistProfiles
        : (existing.artist_profiles as ArtistProfile[]) || [];

    const nextUpc = params.upc || existing.upc || null;
    const nextIsrc = params.tracks?.[0]?.isrc || existing.isrc || null;
    const nextApprovedAt =
      params.eventType === "release.approved" || (nextStatus === "approved" && !existing.approved_at)
        ? eventTime
        : existing.approved_at || null;
    const nextDistributedAt =
      (nextStatus === "distributed" || nextStatus === "live") && !existing.distributed_at
        ? eventTime
        : existing.distributed_at || null;

    await sql`
      UPDATE public.once_distribution_releases
      SET
        status = ${nextStatus},
        store_statuses = ${JSON.stringify(mergedStores)}::jsonb,
        artist_profiles = ${JSON.stringify(nextProfiles)}::jsonb,
        metadata = ${JSON.stringify(updatedMetadata)}::jsonb,
        upc = ${nextUpc},
        isrc = ${nextIsrc},
        approved_at = ${nextApprovedAt},
        distributed_at = ${nextDistributedAt},
        updated_at = ${now}
      WHERE id = ${String(existing.id)}::uuid
    `;

    if (existing.release_id && isValidUuid(String(existing.release_id))) {
      const zedbuteStatus = mapOnceStatusToZedbuteStatus(nextStatus);
      const isLiveOrDone = ["approved", "delivered", "distributed", "live"].includes(zedbuteStatus);
      await sql`
        UPDATE public.music_releases
        SET
          status = ${zedbuteStatus},
          upload_progress = CASE WHEN ${isLiveOrDone} THEN 100 ELSE upload_progress END,
          updated_at = ${now}
        WHERE id = ${String(existing.release_id)}::uuid
      `;
    }

    if (existing.user_id && nextStatus && nextStatus !== existing.status) {
      try {
        await notifyReleaseStatusChange({
          userId: String(existing.user_id),
          releaseId: existing.release_id ? String(existing.release_id) : String(existing.id),
          releaseTitle: String(existing.title || "Music Release"),
          status: nextStatus,
        });
      } catch (notifErr) {
        console.warn("[ONCE Neon] Failed to dispatch artist notification:", notifErr);
      }
    }

    return { found: true, releaseId: existing.release_id ? String(existing.release_id) : null };
  } catch (err) {
    console.error("[ONCE Neon] Exception updating release from webhook:", err);
    throw err;
  }
}
