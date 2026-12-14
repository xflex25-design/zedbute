import type { Request, Response } from "express";
import { getEnvVar, type RuntimeEnv } from "../runtimeEnv";
import { computePayloadDigest, verifyWebhookSignature } from "./crypto";
import { mergeStoreStatuses, onceStore } from "./store";
import {
  checkDbWebhookDuplicate,
  recordDbWebhookEvent,
  syncReleaseWebhookUpdateToDb,
} from "./neonDb";
import type { OnceWebhookPayload } from "./types";

const SUPPORTED_EVENTS = new Set(["release.status_changed", "release.approved"]);
const inFlightDedupeKeys = new Set<string>();

function getSingleHeader(headers: Record<string, string | string[] | undefined>, name: string): string | undefined {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() !== target) continue;
    if (typeof v === "string") return v;
    if (Array.isArray(v) && v.length === 1 && typeof v[0] === "string") return v[0];
  }
  return undefined;
}

export async function processOnceWebhook(
  params: {
    rawBody: Buffer;
    parsedBody: unknown;
    headers: Record<string, string | string[] | undefined>;
  },
  env?: RuntimeEnv
): Promise<{ status: number; body: Record<string, unknown> }> {
  const webhookSecret = getEnvVar("ONCE_WEBHOOK_SECRET", env);

  if (!webhookSecret) {
    console.error("[ONCE Webhook] ONCE_WEBHOOK_SECRET is not configured; rejecting request.");
    return {
      status: 503,
      body: { error: "Webhook endpoint is not configured with a signing secret" },
    };
  }

  const { rawBody, parsedBody, headers } = params;
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
    return { status: 400, body: { error: "Missing raw request body" } };
  }

  const signatureHeader = getSingleHeader(headers, "x-once-signature");
  const eventHeader = getSingleHeader(headers, "x-once-event");
  const deliveryIdHeader = getSingleHeader(headers, "x-once-delivery-id");

  const isValidSignature = verifyWebhookSignature(rawBody, signatureHeader, webhookSecret);
  if (!isValidSignature) {
    const bodyObj = parsedBody && typeof parsedBody === "object" ? (parsedBody as Record<string, unknown>) : {};
    const safeEvent = eventHeader || (typeof bodyObj.event === "string" ? bodyObj.event : "unknown");
    const safeReleaseId = typeof bodyObj.releaseId === "string" ? bodyObj.releaseId : undefined;

    console.warn(`[ONCE Webhook] Rejected unverified payload (event=${safeEvent}, releaseId=${safeReleaseId ?? "n/a"})`);

    const rejectedPayloadSummary = { rejectedReason: "invalid_signature" };

    onceStore.logWebhookEvent({
      eventType: safeEvent,
      onceReleaseId: safeReleaseId,
      signatureVerified: false,
      payload: rejectedPayloadSummary,
      processed: false,
      errorMessage: "Invalid or missing x-once-signature",
    });

    await recordDbWebhookEvent({
      eventType: safeEvent,
      onceReleaseId: safeReleaseId,
      signatureVerified: false,
      payload: rejectedPayloadSummary,
      processed: false,
      errorMessage: "Invalid or missing x-once-signature",
    });

    return { status: 401, body: { error: "Invalid webhook signature" } };
  }

  const payload = parsedBody as Partial<OnceWebhookPayload> | null;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { status: 400, body: { error: "Invalid JSON webhook payload" } };
  }

  const eventType = eventHeader || payload.event;
  if (!eventType || typeof eventType !== "string") {
    return { status: 400, body: { error: "Missing webhook event type" } };
  }

  if (!SUPPORTED_EVENTS.has(eventType)) {
    onceStore.logWebhookEvent({
      eventType,
      onceReleaseId: typeof payload.releaseId === "string" ? payload.releaseId : undefined,
      occurredAt: typeof payload.occurredAt === "string" ? payload.occurredAt : undefined,
      signatureVerified: true,
      payload: payload as Record<string, unknown>,
      processed: true,
      errorMessage: "Ignored unsupported event type",
    });
    return { status: 200, body: { received: true, ignored: true, event: eventType } };
  }

  if (!payload.releaseId || typeof payload.releaseId !== "string") {
    return { status: 400, body: { error: "Missing releaseId in webhook payload" } };
  }

  const payloadDigest = computePayloadDigest(rawBody);
  const dedupeKey = deliveryIdHeader ? `${deliveryIdHeader}:${payloadDigest}` : payloadDigest;

  if (inFlightDedupeKeys.has(dedupeKey)) {
    return { status: 200, body: { received: true, duplicate: true, inFlight: true } };
  }

  const alreadyProcessedLocal = onceStore.hasProcessedWebhookEvent(dedupeKey);
  const alreadyProcessedDb = alreadyProcessedLocal ? true : await checkDbWebhookDuplicate(dedupeKey);

  if (alreadyProcessedLocal || alreadyProcessedDb) {
    return {
      status: 200,
      body: {
        received: true,
        duplicate: true,
        onceReleaseId: payload.releaseId,
      },
    };
  }

  inFlightDedupeKeys.add(dedupeKey);

  try {
    const now = new Date().toISOString();
    const occurredAt =
      typeof payload.occurredAt === "string" && !Number.isNaN(Date.parse(payload.occurredAt))
        ? payload.occurredAt
        : now;

    const localRelease = onceStore.getReleaseByOnceId(payload.releaseId);
    let localMatched = false;

    if (localRelease) {
      localMatched = true;
      const updates: Record<string, unknown> = {};

      if (typeof payload.status === "string" && payload.status.length > 0) {
        updates.status = payload.status;
      }

      if (Array.isArray(payload.storeStatuses)) {
        updates.store_statuses = mergeStoreStatuses(
          localRelease.store_statuses || [],
          payload.storeStatuses
        );
      }

      if (Array.isArray(payload.artistProfiles) && payload.artistProfiles.length > 0) {
        updates.artist_profiles = payload.artistProfiles;
      }

      if (typeof payload.upc === "string" && payload.upc.length > 0) {
        updates.upc = payload.upc;
      }

      if (Array.isArray(payload.tracks)) {
        if (payload.tracks[0]?.isrc) {
          updates.isrc = payload.tracks[0].isrc;
        }
        updates.metadata = {
          ...(localRelease.metadata || {}),
          approvedTracks: payload.tracks,
        };
      }

      if (eventType === "release.approved") {
        updates.status = typeof payload.status === "string" && payload.status ? payload.status : "approved";
        updates.approved_at = occurredAt;
      }

      if (updates.status === "distributed" || updates.status === "live") {
        updates.distributed_at = occurredAt;
      } else if (updates.status === "approved" && !localRelease.approved_at) {
        updates.approved_at = occurredAt;
      }

      onceStore.updateRelease(localRelease.id, updates);
    }

    const dbSyncResult = await syncReleaseWebhookUpdateToDb({
      onceReleaseId: payload.releaseId,
      eventType: eventType as "release.status_changed" | "release.approved",
      status: typeof payload.status === "string" ? payload.status : undefined,
      storeStatuses: Array.isArray(payload.storeStatuses) ? payload.storeStatuses : undefined,
      artistProfiles: Array.isArray(payload.artistProfiles) ? payload.artistProfiles : undefined,
      upc: typeof payload.upc === "string" ? payload.upc : undefined,
      tracks: Array.isArray(payload.tracks) ? payload.tracks : undefined,
      occurredAt,
    });

    const processedAt = new Date().toISOString();

    const dbEventResult = await recordDbWebhookEvent({
      eventType,
      onceReleaseId: payload.releaseId,
      dedupeKey,
      occurredAt,
      processedAt,
      signatureVerified: true,
      payload: payload as Record<string, unknown>,
      processed: true,
    });

    if (dbEventResult.duplicateConflict) {
      return {
        status: 200,
        body: {
          received: true,
          duplicate: true,
          onceReleaseId: payload.releaseId,
        },
      };
    }

    onceStore.logWebhookEvent({
      eventType,
      onceReleaseId: payload.releaseId,
      dedupeKey,
      occurredAt,
      processedAt,
      signatureVerified: true,
      payload: payload as Record<string, unknown>,
      processed: true,
    });

    return {
      status: 200,
      body: {
        received: true,
        event: eventType,
        onceReleaseId: payload.releaseId,
        matched: localMatched || dbSyncResult.found,
        processedAt,
      },
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal processing error";
    console.error("[ONCE Webhook] Error processing verified webhook:", message);

    onceStore.logWebhookEvent({
      eventType,
      onceReleaseId: payload.releaseId,
      dedupeKey,
      occurredAt: typeof payload.occurredAt === "string" ? payload.occurredAt : undefined,
      signatureVerified: true,
      payload: payload as Record<string, unknown>,
      processed: false,
      errorMessage: message,
    });

    return { status: 500, body: { error: "Failed to process webhook notification" } };
  } finally {
    inFlightDedupeKeys.delete(dedupeKey);
  }
}

export async function onceWebhookHandler(req: Request, res: Response) {
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  const result = await processOnceWebhook({
    rawBody: Buffer.isBuffer(rawBody) ? rawBody : Buffer.alloc(0),
    parsedBody: req.body,
    headers: req.headers,
  });
  return res.status(result.status).json(result.body);
}
