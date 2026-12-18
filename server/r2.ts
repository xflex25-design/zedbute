import crypto from "node:crypto";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getEnvVar, type RuntimeEnv } from "./runtimeEnv";

export const ALLOWED_R2_FOLDERS = [
  "cover-art",
  "audio-files",
  "verification-screenshots",
] as const;

export type AllowedR2Folder = (typeof ALLOWED_R2_FOLDERS)[number];

const IMAGE_MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/tiff": "tiff",
  "image/tif": "tiff",
};

const AUDIO_MIME_EXT: Record<string, string> = {
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/vnd.wave": "wav",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/aiff": "aiff",
  "audio/x-aiff": "aiff",
  "video/mp4": "mp4",
};

const SCREENSHOT_MIME_EXT: Record<string, string> = {
  ...IMAGE_MIME_EXT,
  "application/pdf": "pdf",
};

const FOLDER_RULES: Record<
  AllowedR2Folder,
  { maxBytes: number; allowedMimes: Record<string, string>; label: string }
> = {
  "cover-art": {
    maxBytes: 50 * 1024 * 1024, // 50 MB
    allowedMimes: IMAGE_MIME_EXT,
    label: "Cover artwork (JPG, PNG, TIFF, or WebP up to 50 MB)",
  },
  "audio-files": {
    maxBytes: 250 * 1024 * 1024, // 250 MB
    allowedMimes: AUDIO_MIME_EXT,
    label: "Audio track (WAV, FLAC, MP3, M4A, AAC, OGG, or AIFF up to 250 MB)",
  },
  "verification-screenshots": {
    maxBytes: 15 * 1024 * 1024, // 15 MB
    allowedMimes: SCREENSHOT_MIME_EXT,
    label: "Verification screenshot or PDF (up to 15 MB)",
  },
};

export function validateR2UploadInput(params: {
  folder: string;
  contentType: string;
  fileSizeBytes: number;
}):
  | { ok: true; folder: AllowedR2Folder; normalizedMime: string; rules: { maxBytes: number; allowedMimes: Record<string, string>; label: string } }
  | { ok: false; status: number; error: string } {
  if (!ALLOWED_R2_FOLDERS.includes(params.folder as AllowedR2Folder)) {
    return { ok: false, status: 400, error: "Unsupported upload folder" };
  }

  const folder = params.folder as AllowedR2Folder;
  const rules = FOLDER_RULES[folder];
  const normalizedMime = params.contentType.split(";")[0].trim().toLowerCase();
  if (!normalizedMime || !rules.allowedMimes[normalizedMime]) {
    return {
      ok: false,
      status: 400,
      error: `Unsupported file type (${normalizedMime || "unknown"}). Allowed: ${rules.label}`,
    };
  }

  const size = Number(params.fileSizeBytes);
  if (!Number.isFinite(size) || size <= 0 || size > rules.maxBytes) {
    return {
      ok: false,
      status: 400,
      error: `File size must be between 1 byte and ${Math.round(rules.maxBytes / (1024 * 1024))} MB`,
    };
  }

  return { ok: true, folder, normalizedMime, rules };
}

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicUrl: string;
  endpoint: string;
}

function extractR2AccountIdFromHost(hostOrUrl: string): string {
  const match = hostOrUrl.match(/(?:^|:\/\/)([a-zA-Z0-9_-]+)\.(?:(?:eu|fedramp)\.)?r2\.cloudflarestorage\.com/i);
  return match ? match[1] : "";
}

export function getR2Config(env?: RuntimeEnv): { ok: true; config: R2Config } | { ok: false; error: string } {
  const rawAccountId = getEnvVar("R2_ACCOUNT_ID", env);
  const rawEndpoint = getEnvVar("R2_ENDPOINT", env);

  let accountId = rawAccountId;
  let derivedEndpoint = "";

  if (rawAccountId && /r2\.cloudflarestorage\.com/i.test(rawAccountId)) {
    const extracted = extractR2AccountIdFromHost(rawAccountId);
    if (extracted) {
      accountId = extracted;
    }
    if (/^https?:\/\//i.test(rawAccountId)) {
      try {
        derivedEndpoint = new URL(rawAccountId).origin;
      } catch {
        // ignore invalid URL; validated below
      }
    }
  }

  if (!accountId && rawEndpoint) {
    accountId = extractR2AccountIdFromHost(rawEndpoint);
  }

  const accessKeyId = getEnvVar("R2_ACCESS_KEY_ID", env);
  const secretAccessKey = getEnvVar("R2_SECRET_ACCESS_KEY", env);
  const bucketName = getEnvVar("R2_BUCKET_NAME", env) || getEnvVar("R2_BUCKET", env);
  const publicUrl = (
    getEnvVar("R2_PUBLIC_URL", env) ||
    getEnvVar("VITE_R2_PUBLIC_URL", env) ||
    getEnvVar("R2_PUBLIC_DEV_URL", env)
  ).replace(/\/+$/, "");

  const missing: string[] = [];
  if (!accountId && !rawEndpoint) missing.push("R2_ACCOUNT_ID (or R2_ENDPOINT)");
  if (!accessKeyId) missing.push("R2_ACCESS_KEY_ID");
  if (!secretAccessKey) missing.push("R2_SECRET_ACCESS_KEY");
  if (!bucketName) missing.push("R2_BUCKET_NAME");
  if (!publicUrl) missing.push("R2_PUBLIC_URL");

  if (missing.length > 0) {
    return {
      ok: false,
      error: `Cloudflare R2 storage is missing required server environment variable(s): ${missing.join(", ")}`,
    };
  }

  if (accountId && !/^[a-zA-Z0-9_-]{8,64}$/.test(accountId)) {
    return { ok: false, error: "Invalid R2_ACCOUNT_ID format" };
  }

  if (accessKeyId.length === 64) {
    if (secretAccessKey.length === 32) {
      return {
        ok: false,
        error:
          "R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY appear to be swapped in your secrets: R2_ACCESS_KEY_ID has 64 characters (should be the 32-character Access Key ID) and R2_SECRET_ACCESS_KEY has 32 characters (should be the 64-character Secret Access Key).",
      };
    }
    return {
      ok: false,
      error:
        "R2_ACCESS_KEY_ID has length 64, should be 32. Paste your 32-character Cloudflare R2 Access Key ID into R2_ACCESS_KEY_ID (the 64-character value belongs in R2_SECRET_ACCESS_KEY).",
    };
  }

  let endpoint = derivedEndpoint;
  if (rawEndpoint) {
    try {
      const parsedEndpoint = new URL(rawEndpoint);
      if (parsedEndpoint.protocol !== "https:") {
        return { ok: false, error: "R2_ENDPOINT must use https://" };
      }
      endpoint = parsedEndpoint.origin;
    } catch {
      return { ok: false, error: "R2_ENDPOINT must be a valid https:// URL" };
    }
  } else if (!endpoint) {
    endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
  }

  try {
    const parsedPublic = new URL(publicUrl);
    if (parsedPublic.protocol !== "https:") {
      return { ok: false, error: "R2_PUBLIC_URL must use https://" };
    }
  } catch {
    return { ok: false, error: "R2_PUBLIC_URL must be a valid https:// URL" };
  }

  return {
    ok: true,
    config: {
      accountId: accountId || "custom",
      accessKeyId,
      secretAccessKey,
      bucketName,
      publicUrl,
      endpoint,
    },
  };
}

export function createR2S3Client(config: R2Config): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: config.endpoint || `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    forcePathStyle: true,
  });
}

function sanitizeFileExtension(
  fileName: string,
  contentType: string,
  allowedMimes: Record<string, string>
): string {
  const mimeExt = allowedMimes[contentType.toLowerCase()];
  if (mimeExt) return mimeExt;

  const baseName = fileName.split(/[\\/]/).pop() || "";
  const dotIdx = baseName.lastIndexOf(".");
  if (dotIdx > 0) {
    const rawExt = baseName.slice(dotIdx + 1).toLowerCase().replace(/[^a-z0-9]/g, "");
    if (Object.values(allowedMimes).includes(rawExt)) {
      return rawExt;
    }
  }
  return Object.values(allowedMimes)[0] || "bin";
}

export async function createR2PresignedUpload(
  params: {
    userId: string;
    folder: string;
    fileName: string;
    contentType: string;
    fileSizeBytes: number;
  },
  env?: RuntimeEnv
): Promise<
  | {
      ok: true;
      data: {
        uploadUrl: string;
        objectKey: string;
        publicUrl: string;
        expiresInSeconds: number;
      };
    }
  | { ok: false; status: number; error: string }
> {
  const validated = validateR2UploadInput({
    folder: params.folder,
    contentType: params.contentType,
    fileSizeBytes: params.fileSizeBytes,
  });
  if (!validated.ok) {
    return validated;
  }
  const { folder, rules, normalizedMime } = validated;

  const cfgResult = getR2Config(env);
  if ("error" in cfgResult) {
    return { ok: false, status: 503, error: cfgResult.error };
  }

  const safeUserSegment = params.userId.replace(/[^a-zA-Z0-9_-]/g, "") || "user";
  const ext = sanitizeFileExtension(params.fileName, normalizedMime, rules.allowedMimes);
  const objectKey = `${folder}/${safeUserSegment}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const expiresInSeconds = 300;

  const client = createR2S3Client(cfgResult.config);
  const command = new PutObjectCommand({
    Bucket: cfgResult.config.bucketName,
    Key: objectKey,
    ContentType: normalizedMime,
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
  const publicUrl = `${cfgResult.config.publicUrl}/${objectKey}`;

  return {
    ok: true,
    data: {
      uploadUrl,
      objectKey,
      publicUrl,
      expiresInSeconds,
    },
  };
}

export async function uploadBufferToR2(
  params: {
    userId: string;
    folder: AllowedR2Folder;
    fileName: string;
    contentType: string;
    body: Buffer | Uint8Array;
  },
  env?: RuntimeEnv
): Promise<{ objectKey: string; publicUrl: string } | null> {
  const cfgResult = getR2Config(env);
  if (!cfgResult.ok) {
    return null;
  }

  const rules = FOLDER_RULES[params.folder];
  const normalizedMime = params.contentType.split(";")[0].trim().toLowerCase() || "application/octet-stream";
  const ext = sanitizeFileExtension(params.fileName, normalizedMime, rules.allowedMimes);
  const safeUserSegment = params.userId.replace(/[^a-zA-Z0-9_-]/g, "") || "user";
  const objectKey = `${params.folder}/${safeUserSegment}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

  const client = createR2S3Client(cfgResult.config);
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfgResult.config.bucketName,
        Key: objectKey,
        Body: params.body,
        ContentType: normalizedMime,
      })
    );
  } catch (err: any) {
    const rawMsg = String(err?.message || err || "");
    if (/EPROTO|SSL|TLS|handshake failure|alert number 40/i.test(rawMsg)) {
      throw new Error(
        `Cloudflare R2 TLS handshake failed (${cfgResult.config.endpoint}). Verify R2_ACCOUNT_ID or R2_ENDPOINT matches your bucket's Cloudflare R2 S3 endpoint.`
      );
    }
    throw new Error(rawMsg || "Cloudflare R2 upload failed");
  }

  return {
    objectKey,
    publicUrl: `${cfgResult.config.publicUrl}/${objectKey}`,
  };
}

const COVER_ART_KEY_REGEX = /^cover-art\/[a-zA-Z0-9_-]{1,128}\/[a-zA-Z0-9._-]{1,160}$/;

export function isValidCoverArtObjectKey(key: string): boolean {
  if (!key || key.includes("..")) return false;
  return COVER_ART_KEY_REGEX.test(key);
}

export async function readR2CoverArtObject(
  objectKey: string,
  env?: RuntimeEnv
): Promise<
  | { ok: true; body: Uint8Array; contentType: string }
  | { ok: false; status: number; error: string }
> {
  if (!isValidCoverArtObjectKey(objectKey)) {
    return { ok: false, status: 400, error: "Invalid cover art key" };
  }

  const cfgResult = getR2Config(env);
  if (!cfgResult.ok) {
    return { ok: false, status: 503, error: cfgResult.error };
  }

  const client = createR2S3Client(cfgResult.config);
  try {
    const response = await client.send(
      new GetObjectCommand({
        Bucket: cfgResult.config.bucketName,
        Key: objectKey,
      })
    );
    if (!response.Body) {
      return { ok: false, status: 404, error: "Cover art not found" };
    }
    const bytes = await response.Body.transformToByteArray();
    const contentType =
      typeof response.ContentType === "string" && response.ContentType.startsWith("image/")
        ? response.ContentType
        : "image/jpeg";
    return { ok: true, body: bytes, contentType };
  } catch (err: any) {
    const code = Number(err?.$metadata?.httpStatusCode || 0);
    if (code === 404 || err?.name === "NoSuchKey") {
      return { ok: false, status: 404, error: "Cover art not found" };
    }
    return { ok: false, status: 502, error: err?.message || "Failed to fetch cover art from R2" };
  }
}

const ADMIN_DOWNLOAD_KEY_REGEX = /^(cover-art|audio-files)\/[a-zA-Z0-9_-]{1,128}\/[a-zA-Z0-9._-]{1,160}$/;

export function isValidAdminDownloadKey(key: string): boolean {
  if (!key || key.includes("..")) return false;
  return ADMIN_DOWNLOAD_KEY_REGEX.test(key);
}

export async function readR2AdminMediaObject(
  objectKey: string,
  env?: RuntimeEnv
): Promise<
  | { ok: true; body: Uint8Array; contentType: string; fileName: string }
  | { ok: false; status: number; error: string }
> {
  if (!isValidAdminDownloadKey(objectKey)) {
    return { ok: false, status: 400, error: "Invalid media key" };
  }

  const cfgResult = getR2Config(env);
  if (!cfgResult.ok) {
    return { ok: false, status: 503, error: cfgResult.error };
  }

  const client = createR2S3Client(cfgResult.config);
  try {
    const response = await client.send(
      new GetObjectCommand({
        Bucket: cfgResult.config.bucketName,
        Key: objectKey,
      })
    );
    if (!response.Body) {
      return { ok: false, status: 404, error: "Media file not found" };
    }
    const bytes = await response.Body.transformToByteArray();
    const contentType =
      typeof response.ContentType === "string" && response.ContentType
        ? response.ContentType
        : "application/octet-stream";
    const fileName = objectKey.split("/").pop() || "download";
    return { ok: true, body: bytes, contentType, fileName };
  } catch (err: any) {
    const code = Number(err?.$metadata?.httpStatusCode || 0);
    if (code === 404 || err?.name === "NoSuchKey") {
      return { ok: false, status: 404, error: "Media file not found" };
    }
    return { ok: false, status: 502, error: err?.message || "Failed to download media file from R2" };
  }
}
