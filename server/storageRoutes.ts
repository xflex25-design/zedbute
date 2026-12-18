import { Router, type Request, type Response } from "express";
import multer from "multer";
import { authenticateBearerToken } from "./neon";
import {
  createR2PresignedUpload,
  getR2Config,
  readR2AdminMediaObject,
  readR2CoverArtObject,
  uploadBufferToR2,
  validateR2UploadInput,
} from "./r2";
import type { RuntimeEnv } from "./runtimeEnv";

const uploadMultipartFile = multer({
  limits: { fileSize: 250 * 1024 * 1024 },
  storage: multer.memoryStorage(),
});

export interface HttpResponseResult {
  status: number;
  body: Record<string, unknown>;
}

export async function handleStoragePresign(
  params: {
    authorizationHeader?: string | null;
    body: unknown;
  },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }

  const rawBody =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : null;

  if (!rawBody) {
    return { status: 400, body: { error: "Invalid request payload" } };
  }

  const folder = typeof rawBody.folder === "string" ? rawBody.folder.trim() : "";
  const fileName = typeof rawBody.fileName === "string" ? rawBody.fileName.trim() : "";
  const contentType = typeof rawBody.contentType === "string" ? rawBody.contentType.trim() : "";
  const fileSizeBytes = Number(rawBody.fileSizeBytes);

  if (!folder || !fileName || !contentType) {
    return {
      status: 400,
      body: { error: "folder, fileName, contentType, and fileSizeBytes are required" },
    };
  }

  const presigned = await createR2PresignedUpload(
    {
      userId: auth.user.id,
      folder,
      fileName,
      contentType,
      fileSizeBytes,
    },
    env
  );

  if ("error" in presigned) {
    return { status: presigned.status, body: { error: presigned.error } };
  }

  return {
    status: 200,
    body: presigned.data,
  };
}

export async function handleStorageDirectUpload(
  params: {
    authorizationHeader?: string | null;
    folder: string;
    fileName: string;
    contentType: string;
    body: Buffer | Uint8Array;
  },
  env?: RuntimeEnv
): Promise<HttpResponseResult> {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }

  const validated = validateR2UploadInput({
    folder: params.folder,
    contentType: params.contentType,
    fileSizeBytes: params.body.byteLength,
  });
  if (!validated.ok) {
    return { status: validated.status, body: { error: validated.error } };
  }

  const cfgResult = getR2Config(env);
  if ("error" in cfgResult) {
    return { status: 503, body: { error: cfgResult.error } };
  }

  try {
    const uploaded = await uploadBufferToR2(
      {
        userId: auth.user.id,
        folder: validated.folder,
        fileName: params.fileName || `${validated.folder}-${Date.now()}`,
        contentType: validated.normalizedMime,
        body: params.body,
      },
      env
    );
    if (!uploaded) {
      return { status: 503, body: { error: "Cloudflare R2 storage is not configured" } };
    }
    return { status: 200, body: uploaded };
  } catch (err: any) {
    return {
      status: 502,
      body: { error: err?.message || "Cloudflare R2 server upload failed" },
    };
  }
}

export async function handleStorageFileRead(
  objectKey: string,
  env?: RuntimeEnv
) {
  return readR2CoverArtObject(objectKey.trim(), env);
}

export async function handleAdminMediaDownload(
  params: {
    authorizationHeader?: string | null;
    objectKey: string;
  },
  env?: RuntimeEnv
) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { ok: false as const, status: auth.status, error: auth.error };
  }
  if (!auth.user.isAdmin) {
    return { ok: false as const, status: 403, error: "Administrator access required" };
  }
  return readR2AdminMediaObject(params.objectKey.trim(), env);
}

export const storageRouter = Router();

storageRouter.post("/presign", async (req: Request, res: Response) => {
  try {
    const result = await handleStoragePresign({
      authorizationHeader: req.headers.authorization,
      body: req.body,
    });
    return res.status(result.status).json(result.body);
  } catch (err: any) {
    console.error("[R2 Presign] Error:", err?.message || err);
    return res.status(500).json({ error: "Failed to prepare file upload" });
  }
});

storageRouter.post(
  "/upload",
  uploadMultipartFile.single("file"),
  async (req: Request, res: Response) => {
    try {
      const file = req.file;
      if (!file || !file.buffer) {
        return res.status(400).json({ error: "No file uploaded" });
      }
      const folder = typeof req.body?.folder === "string" ? req.body.folder.trim() : "";
      const contentType =
        (typeof req.body?.contentType === "string" && req.body.contentType.trim()) ||
        file.mimetype ||
        "application/octet-stream";

      const result = await handleStorageDirectUpload({
        authorizationHeader: req.headers.authorization,
        folder,
        fileName: file.originalname || "upload.bin",
        contentType,
        body: file.buffer,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error("[R2 Server Upload] Error:", err?.message || err);
      return res.status(500).json({ error: err?.message || "Failed to upload file to Cloudflare R2" });
    }
  }
);

storageRouter.get("/file", async (req: Request, res: Response) => {
  try {
    const key = typeof req.query.key === "string" ? req.query.key : "";
    const result = await handleStorageFileRead(key);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    return res.status(200).send(Buffer.from(result.body));
  } catch (err: any) {
    console.error("[R2 File Read] Error:", err?.message || err);
    return res.status(500).json({ error: "Failed to load cover art" });
  }
});

storageRouter.get("/admin-download", async (req: Request, res: Response) => {
  try {
    const key = typeof req.query.key === "string" ? req.query.key : "";
    const result = await handleAdminMediaDownload({
      authorizationHeader: req.headers.authorization,
      objectKey: key,
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`);
    return res.status(200).send(Buffer.from(result.body));
  } catch (err: any) {
    console.error("[R2 Admin Download] Error:", err?.message || err);
    return res.status(500).json({ error: "Failed to download media file" });
  }
});
