import { Router, type Request, type Response } from "express";
import { authenticateBearerToken } from "./neon";
import { createR2PresignedUpload } from "./r2";
import type { RuntimeEnv } from "./runtimeEnv";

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
