import { neon, IS_NEON_CONFIGURED } from "@/integrations/neon/client";

export type R2StorageFolder = "cover-art" | "audio-files" | "verification-screenshots";

export interface R2PresignResponse {
  uploadUrl: string;
  objectKey: string;
  publicUrl: string;
  expiresInSeconds: number;
}

async function getAuthToken(): Promise<string | null> {
  if (!IS_NEON_CONFIGURED) return null;
  try {
    const { data } = await neon.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

export async function requestR2PresignedUpload(params: {
  folder: R2StorageFolder;
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
}): Promise<R2PresignResponse> {
  const token = await getAuthToken();
  if (!token) {
    throw new Error("You must be signed in to upload files.");
  }

  const res = await fetch("/api/storage/presign", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });

  const payload = (await res.json().catch(() => ({}))) as Partial<R2PresignResponse> & {
    error?: string;
    message?: string;
  };

  if (!res.ok || !payload.uploadUrl || !payload.publicUrl || !payload.objectKey) {
    throw new Error(
      payload.error || payload.message || `Failed to prepare R2 upload (HTTP ${res.status})`
    );
  }

  return {
    uploadUrl: payload.uploadUrl,
    objectKey: payload.objectKey,
    publicUrl: payload.publicUrl,
    expiresInSeconds: payload.expiresInSeconds ?? 300,
  };
}

export async function uploadFileToR2(
  params: {
    folder: R2StorageFolder;
    file: File;
    contentType?: string;
  },
  onProgress?: (percent: number) => void,
  timeoutMs = 180_000
): Promise<{ objectKey: string; publicUrl: string }> {
  const contentType =
    params.contentType ||
    params.file.type ||
    (params.folder === "audio-files" ? "audio/mpeg" : "image/jpeg");

  const presigned = await requestR2PresignedUpload({
    folder: params.folder,
    fileName: params.file.name || `${params.folder}-${Date.now()}`,
    contentType,
    fileSizeBytes: params.file.size,
  });

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", presigned.uploadUrl, true);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.timeout = timeoutMs;

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0 && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(`Cloudflare R2 upload failed with HTTP ${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error("Network error while uploading to Cloudflare R2"));
    xhr.ontimeout = () => reject(new Error("Upload to Cloudflare R2 timed out"));
    xhr.send(params.file);
  });

  return {
    objectKey: presigned.objectKey,
    publicUrl: presigned.publicUrl,
  };
}

export async function callAuthenticatedApi<T = unknown>(
  endpoint: string,
  body: Record<string, unknown>
): Promise<T> {
  const token = await getAuthToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  const payload = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    message?: string;
  };

  if (!res.ok) {
    const err = new Error(payload?.error || payload?.message || `Request failed (${res.status})`);
    (err as any).status = res.status;
    throw err;
  }

  return payload;
}

export function resolvePublicShowcaseUrl(fileName: string, fallbackLocalAsset: string): string {
  const base = (import.meta.env.VITE_R2_PUBLIC_URL as string | undefined)?.trim();
  if (!base) {
    return fallbackLocalAsset;
  }
  return `${base.replace(/\/+$/, "")}/cover-art/${encodeURIComponent(fileName)}`;
}
