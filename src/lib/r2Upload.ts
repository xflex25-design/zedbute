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

async function uploadViaServerProxy(
  params: {
    folder: R2StorageFolder;
    file: File;
    contentType: string;
  },
  token: string,
  onProgress?: (percent: number) => void,
  timeoutMs = 180_000
): Promise<{ objectKey: string; publicUrl: string }> {
  const formData = new FormData();
  formData.append("file", params.file);
  formData.append("folder", params.folder);
  formData.append("contentType", params.contentType);

  return new Promise<{ objectKey: string; publicUrl: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/storage/upload", true);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.timeout = timeoutMs;

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0 && onProgress) {
        onProgress(Math.min(95, Math.round((ev.loaded / ev.total) * 95)));
      }
    };

    xhr.onload = () => {
      let payload: Partial<{ objectKey: string; publicUrl: string; error: string; message: string }> = {};
      try {
        payload = JSON.parse(xhr.responseText || "{}");
      } catch {
        payload = {};
      }
      if (xhr.status >= 200 && xhr.status < 300 && payload.objectKey && payload.publicUrl) {
        onProgress?.(100);
        resolve({
          objectKey: payload.objectKey,
          publicUrl: payload.publicUrl,
        });
      } else {
        reject(
          new Error(
            payload.error ||
              payload.message ||
              `Cloudflare R2 server upload failed with HTTP ${xhr.status}`
          )
        );
      }
    };

    xhr.onerror = () =>
      reject(new Error("Network error while reaching the upload server"));
    xhr.ontimeout = () =>
      reject(new Error("Server upload to Cloudflare R2 timed out"));
    xhr.send(formData);
  });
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
  const token = await getAuthToken();
  if (!token) {
    throw new Error("You must be signed in to upload files.");
  }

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

  try {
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
          const xmlMsgMatch = xhr.responseText?.match(/<Message>([^<]+)<\/Message>/i);
          const detail = xmlMsgMatch?.[1]?.trim();
          const err = new Error(detail || `Cloudflare R2 upload failed with HTTP ${xhr.status}`);
          (err as Error & { fallbackEligible?: boolean }).fallbackEligible =
            xhr.status === 0 || xhr.status === 403 || xhr.status >= 500;
          reject(err);
        }
      };

      xhr.onerror = () => {
        const err = new Error("Network error while uploading to Cloudflare R2");
        (err as Error & { fallbackEligible?: boolean }).fallbackEligible = true;
        reject(err);
      };
      xhr.ontimeout = () => {
        const err = new Error("Upload to Cloudflare R2 timed out");
        (err as Error & { fallbackEligible?: boolean }).fallbackEligible = true;
        reject(err);
      };
      xhr.send(params.file);
    });

    return {
      objectKey: presigned.objectKey,
      publicUrl: presigned.publicUrl,
    };
  } catch (directErr) {
    const fallbackEligible = Boolean(
      (directErr as (Error & { fallbackEligible?: boolean }) | null)?.fallbackEligible
    );
    if (!fallbackEligible) {
      throw directErr;
    }

    onProgress?.(0);
    return uploadViaServerProxy(
      {
        folder: params.folder,
        file: params.file,
        contentType,
      },
      token,
      onProgress,
      timeoutMs
    );
  }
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

export async function callAuthenticatedGet<T = unknown>(endpoint: string): Promise<T> {
  const token = await getAuthToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(endpoint, {
    method: "GET",
    headers,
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

export async function downloadAdminMediaFile(
  mediaUrlOrKey: string,
  suggestedFilename?: string
): Promise<void> {
  const trimmed = (mediaUrlOrKey || "").trim();
  if (!trimmed) {
    throw new Error("No file URL available");
  }

  const keyMatch = trimmed.match(/((?:cover-art|audio-files)\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+)(?:\?.*)?$/);
  let blob: Blob | null = null;
  let filename = suggestedFilename || trimmed.split("/").pop()?.split("?")[0] || "file";

  if (keyMatch) {
    const token = await getAuthToken();
    const res = await fetch(`/api/storage/admin-download?key=${encodeURIComponent(keyMatch[1])}`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (res.ok) {
      blob = await res.blob();
      const disp = res.headers.get("Content-Disposition");
      const m = disp?.match(/filename="([^"]+)"/);
      if (m?.[1] && !suggestedFilename) {
        filename = m[1];
      }
    }
  }

  if (!blob) {
    const directRes = await fetch(trimmed);
    if (!directRes.ok) {
      throw new Error(`Could not download file (HTTP ${directRes.status})`);
    }
    blob = await directRes.blob();
  }

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export function resolvePublicShowcaseUrl(fileName: string, fallbackLocalAsset: string): string {
  const base = (import.meta.env.VITE_R2_PUBLIC_URL as string | undefined)?.trim();
  if (!base) {
    return fallbackLocalAsset;
  }
  return `${base.replace(/\/+$/, "")}/cover-art/${encodeURIComponent(fileName)}`;
}

export function getR2CoverProxyUrl(imageUrl?: string | null): string | null {
  if (!imageUrl || typeof imageUrl !== "string") return null;
  const trimmed = imageUrl.trim();
  if (!trimmed || trimmed.startsWith("blob:") || trimmed.startsWith("data:") || trimmed.startsWith("/api/storage/file")) {
    return null;
  }
  const match = trimmed.match(/\/(cover-art\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+)(?:\?.*)?$/);
  if (!match) return null;
  return `/api/storage/file?key=${encodeURIComponent(match[1])}`;
}

export function handleCoverImageError(
  event: { currentTarget: HTMLImageElement },
  localFallbackUrl?: string | null
): void {
  const img = event.currentTarget;
  if (!img.dataset.r2ProxyTried) {
    img.dataset.r2ProxyTried = "1";
    const proxyUrl = getR2CoverProxyUrl(img.src);
    if (proxyUrl) {
      img.src = proxyUrl;
      return;
    }
  }
  if (localFallbackUrl && !img.dataset.localFallbackTried) {
    img.dataset.localFallbackTried = "1";
    img.src = localFallbackUrl;
    return;
  }
  if (!img.dataset.defaultFallbackTried) {
    img.dataset.defaultFallbackTried = "1";
    img.src = "/covers/mr-gbp.jpg";
    return;
  }
  img.style.display = "block";
}
