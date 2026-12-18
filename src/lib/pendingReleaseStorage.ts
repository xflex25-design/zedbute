import type { SubmitReleasePayload } from "@/services/releaseSubmission";

export interface PendingReleaseEntry {
  pendingId: string;
  payload: SubmitReleasePayload;
  clearDraftKey?: string;
  createdReleaseId?: string;
  createdAt: string;
}

const KEY_PREFIX = "zedbute_pending_release_";

function generatePendingId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return "pend_" + Array.from(arr, b => b.toString(16).padStart(2, "0")).join("");
  }
  return `pend_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function readFromStorage(storage: Storage | undefined, key: string): PendingReleaseEntry | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingReleaseEntry;
    if (parsed && parsed.payload && parsed.payload.title && parsed.payload.artistName) {
      return parsed;
    }
  } catch {
    // ignore malformed entry
  }
  return null;
}

function writeToStorage(storage: Storage | undefined, key: string, value: PendingReleaseEntry): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function savePendingReleasePayload(
  payload: SubmitReleasePayload,
  opts?: { clearDraftKey?: string }
): string {
  const pendingId = generatePendingId();
  const entry: PendingReleaseEntry = {
    pendingId,
    payload,
    clearDraftKey: opts?.clearDraftKey,
    createdAt: new Date().toISOString(),
  };

  const storageKey = `${KEY_PREFIX}${pendingId}`;
  writeToStorage(typeof sessionStorage !== "undefined" ? sessionStorage : undefined, storageKey, entry);
  writeToStorage(typeof localStorage !== "undefined" ? localStorage : undefined, storageKey, entry);

  return pendingId;
}

export function loadPendingReleasePayload(pendingId?: string | null): PendingReleaseEntry | null {
  if (!pendingId) return null;
  const storageKey = `${KEY_PREFIX}${pendingId}`;

  return (
    readFromStorage(typeof sessionStorage !== "undefined" ? sessionStorage : undefined, storageKey) ||
    readFromStorage(typeof localStorage !== "undefined" ? localStorage : undefined, storageKey)
  );
}

export function markPendingReleaseCreated(pendingId: string, releaseId: string): void {
  if (!pendingId || !releaseId) return;
  const storageKey = `${KEY_PREFIX}${pendingId}`;
  const existing = loadPendingReleasePayload(pendingId);
  if (!existing) return;

  const updated: PendingReleaseEntry = {
    ...existing,
    createdReleaseId: releaseId,
  };
  writeToStorage(typeof sessionStorage !== "undefined" ? sessionStorage : undefined, storageKey, updated);
  writeToStorage(typeof localStorage !== "undefined" ? localStorage : undefined, storageKey, updated);
}

export function clearPendingReleasePayload(pendingId?: string | null): void {
  if (!pendingId) return;
  const storageKey = `${KEY_PREFIX}${pendingId}`;
  const existing = loadPendingReleasePayload(pendingId);

  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem(storageKey);
    if (existing?.clearDraftKey) {
      localStorage.removeItem(existing.clearDraftKey);
    }
  } catch {
    // ignore
  }
}
