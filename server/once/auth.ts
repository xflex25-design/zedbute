import type { ApiRequest, ApiResponse } from "../edgeRouter";
import { authenticateBearerToken, getNeonSql, isValidUuid } from "../neon";
import { getEnvVar } from "../runtimeEnv";
import { decryptToken } from "./crypto";
import { onceStore } from "./store";
import type { OnceDistributionReleaseRecord } from "./types";

export interface AuthenticatedZedbuteUser {
  id: string;
  email?: string;
  jwt: string;
  isAdmin: boolean;
}

export async function authenticateRequest(req: ApiRequest): Promise<
  | { ok: true; user: AuthenticatedZedbuteUser }
  | { ok: false; status: number; error: string }
> {
  return authenticateBearerToken(
    typeof req.headers.authorization === "string" ? req.headers.authorization : undefined
  );
}

export async function requireAuthenticatedUser(
  req: ApiRequest,
  res: ApiResponse
): Promise<AuthenticatedZedbuteUser | null> {
  const result = await authenticateRequest(req);
  if ("error" in result) {
    res.status(result.status).json({ error: result.error });
    return null;
  }
  return result.user;
}

export async function requireAdminUser(
  req: ApiRequest,
  res: ApiResponse
): Promise<AuthenticatedZedbuteUser | null> {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return null;
  if (!user.isAdmin) {
    res.status(403).json({ error: "Administrator access required" });
    return null;
  }
  return user;
}

export async function resolveOnceTokenForUser(
  userId: string
): Promise<{ token: string; isDedicatedUserToken: boolean }> {
  const localAccount = onceStore.getAccount(userId);
  if (localAccount?.encryptedAccessToken) {
    const decrypted = decryptToken(localAccount.encryptedAccessToken);
    if (decrypted) {
      return { token: decrypted, isDedicatedUserToken: true };
    }
  }

  const sql = getNeonSql();
  if (sql && isValidUuid(userId)) {
    try {
      const rows = await sql`
        SELECT encrypted_access_token
        FROM public.once_accounts
        WHERE user_id = ${userId}::uuid
        LIMIT 1
      `;
      const encrypted = rows[0]?.encrypted_access_token;
      if (typeof encrypted === "string" && encrypted) {
        const decrypted = decryptToken(encrypted);
        if (decrypted) {
          return { token: decrypted, isDedicatedUserToken: true };
        }
      }
    } catch {
      // Fall through to partner token if configured
    }
  }

  return {
    token: getEnvVar("ONCE_ACCESS_TOKEN"),
    isDedicatedUserToken: false,
  };
}

function normalizeDbRelease(row: Record<string, unknown>): OnceDistributionReleaseRecord {
  return {
    id: String(row.id),
    release_id: row.release_id ? String(row.release_id) : undefined,
    user_id: String(row.user_id),
    once_release_id: row.once_release_id ? String(row.once_release_id) : undefined,
    once_draft_id: row.once_draft_id ? String(row.once_draft_id) : undefined,
    title: String(row.title || "Untitled"),
    primary_artist: String(row.primary_artist || "Unknown Artist"),
    release_type: String(row.release_type || "single"),
    upc: row.upc ? String(row.upc) : undefined,
    isrc: row.isrc ? String(row.isrc) : undefined,
    cover_art_url: row.cover_art_url ? String(row.cover_art_url) : undefined,
    audio_url: row.audio_url ? String(row.audio_url) : undefined,
    metadata: (row.metadata as Record<string, unknown>) || {},
    distribution_store_ids: Array.isArray(row.distribution_store_ids)
      ? (row.distribution_store_ids as number[])
      : [],
    store_statuses: Array.isArray(row.store_statuses) ? row.store_statuses : [],
    artist_profiles: Array.isArray(row.artist_profiles) ? row.artist_profiles : [],
    status: String(row.status || "draft"),
    is_ai_detected: Boolean(row.is_ai_detected),
    ai_score: typeof row.ai_score === "number" ? row.ai_score : undefined,
    predicted_ai_model: row.predicted_ai_model ? String(row.predicted_ai_model) : undefined,
    acr_matched: Boolean(row.acr_matched),
    acr_best_match: row.acr_best_match as OnceDistributionReleaseRecord["acr_best_match"],
    credit_cost: typeof row.credit_cost === "number" ? row.credit_cost : 1,
    credits_debited: typeof row.credits_debited === "number" ? row.credits_debited : 0,
    exchange_rate_snapshot: ((row.metadata as Record<string, unknown>)?.exchangeRateSnapshot as OnceDistributionReleaseRecord["exchange_rate_snapshot"]) || null,
    submission_error: row.submission_error ? String(row.submission_error) : undefined,
    submitted_at: row.submitted_at ? String(row.submitted_at) : undefined,
    approved_at: row.approved_at ? String(row.approved_at) : undefined,
    distributed_at: row.distributed_at ? String(row.distributed_at) : undefined,
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || new Date().toISOString()),
  };
}

function deduplicateReleases(records: OnceDistributionReleaseRecord[]): OnceDistributionReleaseRecord[] {
  const map = new Map<string, OnceDistributionReleaseRecord>();
  for (const r of records) {
    const key = r.once_release_id || r.id;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, r);
    } else {
      const existingTime = Date.parse(existing.updated_at || "") || 0;
      const candidateTime = Date.parse(r.updated_at || "") || 0;
      if (candidateTime >= existingTime) {
        map.set(key, r);
      }
    }
  }
  return Array.from(map.values());
}

export async function getUserOwnedReleases(
  authUser: AuthenticatedZedbuteUser
): Promise<OnceDistributionReleaseRecord[]> {
  const localOwned = onceStore.listReleases(authUser.id);
  let dbOwned: OnceDistributionReleaseRecord[] = [];

  const sql = getNeonSql();
  if (sql && isValidUuid(authUser.id)) {
    try {
      const rows = await sql`
        SELECT *
        FROM public.once_distribution_releases
        WHERE user_id = ${authUser.id}::uuid
        ORDER BY created_at DESC
      `;
      dbOwned = rows.map((row) => normalizeDbRelease(row as Record<string, unknown>));
    } catch {
      // Use local store records if Neon SQL query fails
    }
  }

  return deduplicateReleases([...localOwned, ...dbOwned]);
}

export async function getVerifiedOwnedRelease(
  releaseIdOrOnceId: string,
  authUser: AuthenticatedZedbuteUser
): Promise<
  | { ok: true; release: OnceDistributionReleaseRecord }
  | { ok: false; status: number; error: string }
> {
  const targetId = releaseIdOrOnceId.trim();
  if (!targetId) {
    return { ok: false, status: 400, error: "Release ID is required" };
  }

  const localMatch = onceStore.getRelease(targetId) || onceStore.getReleaseByOnceId(targetId);
  if (localMatch) {
    if (localMatch.user_id !== authUser.id) {
      return { ok: false, status: 403, error: "You do not have permission to view analytics for this release" };
    }
    return { ok: true, release: localMatch };
  }

  const sql = getNeonSql();
  if (!sql) {
    return { ok: false, status: 403, error: "Release not found or not owned by your account" };
  }

  try {
    let matchedRow: Record<string, unknown> | null = null;

    if (isValidUuid(targetId)) {
      const byId = await sql`
        SELECT *
        FROM public.once_distribution_releases
        WHERE id = ${targetId}::uuid OR release_id = ${targetId}::uuid
        LIMIT 1
      `;
      if (byId.length > 0) matchedRow = byId[0] as Record<string, unknown>;
    }

    if (!matchedRow) {
      const byOnceId = await sql`
        SELECT *
        FROM public.once_distribution_releases
        WHERE once_release_id = ${targetId}
        LIMIT 1
      `;
      if (byOnceId.length > 0) matchedRow = byOnceId[0] as Record<string, unknown>;
    }

    if (!matchedRow) {
      return { ok: false, status: 403, error: "Release not found or not owned by your account" };
    }

    const normalized = normalizeDbRelease(matchedRow);
    if (normalized.user_id !== authUser.id) {
      return { ok: false, status: 403, error: "You do not have permission to view analytics for this release" };
    }

    return { ok: true, release: normalized };
  } catch {
    return { ok: false, status: 403, error: "Release access verification failed" };
  }
}

export async function getAllManagedReleases(
  authUser: AuthenticatedZedbuteUser
): Promise<OnceDistributionReleaseRecord[]> {
  if (!authUser.isAdmin) {
    return [];
  }

  const localAll = onceStore.listReleases();
  let dbAll: OnceDistributionReleaseRecord[] = [];
  const sql = getNeonSql();

  if (sql) {
    try {
      const rows = await sql`
        SELECT *
        FROM public.once_distribution_releases
        ORDER BY created_at DESC
      `;
      dbAll = rows.map((row) => normalizeDbRelease(row as Record<string, unknown>));
    } catch {
      // Use local records if Neon SQL fails
    }
  }

  return deduplicateReleases([...localAll, ...dbAll]);
}
