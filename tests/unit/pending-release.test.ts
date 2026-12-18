import { beforeEach, describe, expect, it } from "vitest";
import {
  clearPendingReleasePayload,
  loadPendingReleasePayload,
  markPendingReleaseCreated,
  savePendingReleasePayload,
} from "@/lib/pendingReleaseStorage";
import type { SubmitReleasePayload } from "@/services/releaseSubmission";

const samplePayload: SubmitReleasePayload = {
  title: "Lusaka Dawn",
  artistName: "Chanda Mwanza",
  releaseType: "single",
  genre: "Afrobeat",
  releaseDate: "2026-12-20",
  coverArtUrl: "https://cdn.example.com/cover.jpg",
  audioUrl: "https://cdn.example.com/audio.wav",
  rightsConfirmed: true,
  tracks: [
    {
      title: "Lusaka Dawn",
      audioUrl: "https://cdn.example.com/audio.wav",
    },
  ],
};

describe("pendingReleaseStorage", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("stages and reloads a pending release payload across sessionStorage and localStorage", () => {
    const draftKey = "zedbute_upload_release_draft_v1";
    localStorage.setItem(draftKey, JSON.stringify({ title: "Lusaka Dawn" }));

    const pendingId = savePendingReleasePayload(samplePayload, { clearDraftKey: draftKey });
    expect(pendingId).toBeTruthy();

    const loaded = loadPendingReleasePayload(pendingId);
    expect(loaded).not.toBeNull();
    expect(loaded?.payload.title).toBe("Lusaka Dawn");
    expect(loaded?.payload.artistName).toBe("Chanda Mwanza");
    expect(loaded?.clearDraftKey).toBe(draftKey);
    expect(loaded?.createdReleaseId).toBeUndefined();

    // Draft remains untouched until payment completes and clears it
    expect(localStorage.getItem(draftKey)).not.toBeNull();
  });

  it("records createdReleaseId for retry idempotency and clears both storages + draftKey", () => {
    const draftKey = "zedbute_upload_release_draft_v1";
    localStorage.setItem(draftKey, JSON.stringify({ title: "Lusaka Dawn" }));

    const pendingId = savePendingReleasePayload(samplePayload, { clearDraftKey: draftKey });
    markPendingReleaseCreated(pendingId, "rel-neon-123");

    // Simulate sessionStorage loss while localStorage survives
    sessionStorage.clear();
    const reloaded = loadPendingReleasePayload(pendingId);
    expect(reloaded?.createdReleaseId).toBe("rel-neon-123");

    clearPendingReleasePayload(pendingId);
    expect(loadPendingReleasePayload(pendingId)).toBeNull();
    expect(localStorage.getItem(draftKey)).toBeNull();
  });

  it("returns null for missing or malformed entries", () => {
    expect(loadPendingReleasePayload(null)).toBeNull();
    expect(loadPendingReleasePayload("does-not-exist")).toBeNull();

    sessionStorage.setItem("zedbute_pending_release_bad", "{not-json");
    expect(loadPendingReleasePayload("bad")).toBeNull();
  });
});
