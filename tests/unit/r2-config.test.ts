// @vitest-environment node
import { describe, it, expect } from "vitest";
import { getR2Config, isValidAdminDownloadKey, isValidCoverArtObjectKey, validateR2UploadInput } from "../../server/r2";
import { getR2CoverProxyUrl } from "../../src/lib/r2Upload";

describe("Cloudflare R2 config parsing", () => {
  const baseEnv = {
    R2_ACCESS_KEY_ID: "key-123",
    R2_SECRET_ACCESS_KEY: "secret-123",
    R2_BUCKET_NAME: "zedbute-media",
    R2_PUBLIC_URL: "https://media.zedbute.com",
  };

  it("uses standard R2 endpoint when R2_ACCOUNT_ID is provided", () => {
    const res = getR2Config({
      ...baseEnv,
      R2_ACCOUNT_ID: "abcdef1234567890",
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.config.accountId).toBe("abcdef1234567890");
      expect(res.config.endpoint).toBe("https://abcdef1234567890.r2.cloudflarestorage.com");
    }
  });

  it("preserves EU jurisdiction R2_ENDPOINT even when R2_ACCOUNT_ID is also set", () => {
    const res = getR2Config({
      ...baseEnv,
      R2_ACCOUNT_ID: "abcdef1234567890",
      R2_ENDPOINT: "https://abcdef1234567890.eu.r2.cloudflarestorage.com/zedbute-media",
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.config.accountId).toBe("abcdef1234567890");
      expect(res.config.endpoint).toBe("https://abcdef1234567890.eu.r2.cloudflarestorage.com");
    }
  });

  it("extracts accountId when R2_ACCOUNT_ID is pasted as a full R2 URL", () => {
    const res = getR2Config({
      ...baseEnv,
      R2_ACCOUNT_ID: "https://abcdef1234567890.r2.cloudflarestorage.com",
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.config.accountId).toBe("abcdef1234567890");
      expect(res.config.endpoint).toBe("https://abcdef1234567890.r2.cloudflarestorage.com");
    }
  });

  it("validates cover-art object keys strictly and prevents path traversal", () => {
    expect(isValidCoverArtObjectKey("cover-art/user_123/170000-abc.jpg")).toBe(true);
    expect(isValidCoverArtObjectKey("cover-art/../secret/file.jpg")).toBe(false);
    expect(isValidCoverArtObjectKey("verification-screenshots/user_123/id.png")).toBe(false);
    expect(isValidCoverArtObjectKey("audio-files/user_123/track.wav")).toBe(false);
  });

  it("validates admin media download keys for cover-art and audio-files only", () => {
    expect(isValidAdminDownloadKey("cover-art/user_123/170000-abc.jpg")).toBe(true);
    expect(isValidAdminDownloadKey("audio-files/user_123/170000-track.wav")).toBe(true);
    expect(isValidAdminDownloadKey("audio-files/../secret/track.wav")).toBe(false);
    expect(isValidAdminDownloadKey("verification-screenshots/user_123/id.png")).toBe(false);
    expect(isValidAdminDownloadKey("")).toBe(false);
  });

  it("extracts fallback /api/storage/file proxy URL for R2 cover art URLs", () => {
    expect(
      getR2CoverProxyUrl("https://pub-abc123.r2.dev/cover-art/user_1/123-cover.jpg")
    ).toBe("/api/storage/file?key=cover-art%2Fuser_1%2F123-cover.jpg");
    expect(getR2CoverProxyUrl("blob:http://localhost:3000/123")).toBeNull();
    expect(getR2CoverProxyUrl("/api/storage/file?key=cover-art%2Fu%2Fa.jpg")).toBeNull();
  });

  it("validates upload inputs including 50 MB cover art, TIFF, AIFF, and MP4 support", () => {
    expect(
      validateR2UploadInput({
        folder: "cover-art",
        contentType: "image/tiff",
        fileSizeBytes: 36 * 1024 * 1024,
      })
    ).toMatchObject({ ok: true, folder: "cover-art", normalizedMime: "image/tiff" });

    expect(
      validateR2UploadInput({
        folder: "audio-files",
        contentType: "audio/aiff; charset=binary",
        fileSizeBytes: 120 * 1024 * 1024,
      })
    ).toMatchObject({ ok: true, folder: "audio-files", normalizedMime: "audio/aiff" });

    expect(
      validateR2UploadInput({
        folder: "audio-files",
        contentType: "video/mp4",
        fileSizeBytes: 40 * 1024 * 1024,
      })
    ).toMatchObject({ ok: true, folder: "audio-files", normalizedMime: "video/mp4" });

    expect(
      validateR2UploadInput({
        folder: "unknown-folder",
        contentType: "image/jpeg",
        fileSizeBytes: 1024,
      })
    ).toMatchObject({ ok: false, status: 400 });

    expect(
      validateR2UploadInput({
        folder: "cover-art",
        contentType: "image/jpeg",
        fileSizeBytes: 51 * 1024 * 1024,
      })
    ).toMatchObject({ ok: false, status: 400 });
  });

  it("detects when R2_ACCESS_KEY_ID has length 64 or is swapped with R2_SECRET_ACCESS_KEY", () => {
    const swapped = getR2Config({
      ...baseEnv,
      R2_ACCOUNT_ID: "abcdef1234567890abcdef1234567890",
      R2_ACCESS_KEY_ID: "a".repeat(64),
      R2_SECRET_ACCESS_KEY: "b".repeat(32),
    });
    expect(swapped.ok).toBe(false);
    if (!swapped.ok) {
      expect(swapped.error).toContain("swapped");
    }

    const wrongLen = getR2Config({
      ...baseEnv,
      R2_ACCOUNT_ID: "abcdef1234567890abcdef1234567890",
      R2_ACCESS_KEY_ID: "a".repeat(64),
      R2_SECRET_ACCESS_KEY: "c".repeat(64),
    });
    expect(wrongLen.ok).toBe(false);
    if (!wrongLen.ok) {
      expect(wrongLen.error).toContain("length 64, should be 32");
    }
  });
});
