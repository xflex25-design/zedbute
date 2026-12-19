import { Buffer } from "node:buffer";
import { handleAdminLogin, handleAdminStatus } from "./adminAuth";
import {
  approvePremiumHandler,
  completePayoutHandler,
  creditWalletHandler,
  listAdminReleasesHandler,
  listUserReleasesHandler,
  markReleasePendingHandler,
  notifyPlaylistStatusHandler,
  notifyPlaylistSubmissionHandler,
  reviewAdminReleaseHandler,
  sendClaimInstructionsHandler,
  submitReleaseHandler,
  verifyLencoPaymentHandler,
} from "./appRoutes";
import { onceEdgeRouter } from "./once/routes";
import { processOnceWebhook } from "./once/webhook";
import { getAllowedOrigins, setActiveRuntimeEnv, type RuntimeEnv } from "./runtimeEnv";
import {
  handleAdminMediaDownload,
  handleStorageDirectUpload,
  handleStorageFileRead,
  handleStoragePresign,
} from "./storageRoutes";

function buildCorsHeaders(request: Request, env: RuntimeEnv): Record<string, string> {
  const origin = request.headers.get("origin") || "";
  const allowedOrigins = getAllowedOrigins(origin, env);
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
  if (origin && allowedOrigins.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Credentials"] = "true";
  }
  return headers;
}

function jsonResponse(
  status: number,
  body: unknown,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders,
    },
  });
}

async function parseJsonBody(request: Request): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const text = await request.text();
    if (!text.trim()) return { ok: true, data: {} };
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

export async function handleEdgeApiRequest(
  request: Request,
  env: RuntimeEnv = {},
  options?: { runtimeName?: string; clientIpHeader?: string }
): Promise<Response> {
  setActiveRuntimeEnv(env);

  const corsHeaders = buildCorsHeaders(request, env);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const authHeader = request.headers.get("authorization");

  try {
    if (request.method === "GET" && pathname === "/api/health") {
      return jsonResponse(
        200,
        {
          status: "ok",
          service: "Zedbute Music Distribution Engine",
          runtime: options?.runtimeName || "serverless-api",
          time: new Date().toISOString(),
        },
        corsHeaders
      );
    }

    if (
      request.method === "POST" &&
      (pathname === "/api/storage/presign" || pathname === "/api/r2/presign")
    ) {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await handleStoragePresign({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (
      request.method === "POST" &&
      (pathname === "/api/storage/upload" || pathname === "/api/r2/upload")
    ) {
      let formData: FormData;
      try {
        formData = await request.formData();
      } catch {
        return jsonResponse(400, { error: "Invalid multipart form data" }, corsHeaders);
      }
      const fileEntry = formData.get("file");
      if (!fileEntry || typeof fileEntry === "string" || typeof (fileEntry as Blob).arrayBuffer !== "function") {
        return jsonResponse(400, { error: "No file uploaded" }, corsHeaders);
      }
      const fileBlob = fileEntry as File;
      const folderEntry = formData.get("folder");
      const contentTypeEntry = formData.get("contentType");
      const folder = typeof folderEntry === "string" ? folderEntry.trim() : "";
      const contentType =
        (typeof contentTypeEntry === "string" && contentTypeEntry.trim()) ||
        fileBlob.type ||
        "application/octet-stream";
      const fileName = typeof fileBlob.name === "string" && fileBlob.name ? fileBlob.name : "upload.bin";
      const body = Buffer.from(await fileBlob.arrayBuffer());
      const res = await handleStorageDirectUpload(
        {
          authorizationHeader: authHeader,
          folder,
          fileName,
          contentType,
          body,
        },
        env
      );
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (
      request.method === "GET" &&
      (pathname === "/api/storage/file" || pathname === "/api/r2/file")
    ) {
      const key = url.searchParams.get("key") || "";
      const res = await handleStorageFileRead(key, env);
      if (!res.ok) return jsonResponse(res.status, { error: res.error }, corsHeaders);
      return new Response(res.body, {
        status: 200,
        headers: {
          "Content-Type": res.contentType,
          "Cache-Control": "public, max-age=31536000, immutable",
          ...corsHeaders,
        },
      });
    }

    if (
      request.method === "GET" &&
      (pathname === "/api/storage/admin-download" || pathname === "/api/r2/admin-download")
    ) {
      const key = url.searchParams.get("key") || "";
      const res = await handleAdminMediaDownload(
        { authorizationHeader: authHeader, objectKey: key },
        env
      );
      if (!res.ok) return jsonResponse(res.status, { error: res.error }, corsHeaders);
      return new Response(res.body, {
        status: 200,
        headers: {
          "Content-Type": res.contentType,
          "Content-Disposition": `attachment; filename="${res.fileName}"`,
          ...corsHeaders,
        },
      });
    }

    if (request.method === "POST" && pathname === "/api/auth/admin-login") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const clientIp =
        (options?.clientIpHeader && request.headers.get(options.clientIpHeader)) ||
        request.headers.get("cf-connecting-ip") ||
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        "unknown";
      const origin = request.headers.get("origin") || request.headers.get("referer") || undefined;
      const res = await handleAdminLogin(
        { clientIp, origin, body: parsed.data },
        {
          getEnv: () => ({
            adminEmail: env.ADMIN_EMAIL,
            adminPassword: env.ADMIN_PASSWORD,
          }),
          isConfigured: () => Boolean(env.DATABASE_URL && (env.NEON_URL || env.VITE_NEON_URL)),
          ensureAdminAccount: async (email, password, reqOrigin) => {
            const { provisionNeonAdminAccount } = await import("./adminAuth");
            return provisionNeonAdminAccount(email, password, env, reqOrigin || origin);
          },
        }
      );
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "GET" && pathname === "/api/auth/admin-status") {
      const res = await handleAdminStatus(authHeader, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "GET" && pathname === "/api/releases/mine") {
      const res = await listUserReleasesHandler({ authorizationHeader: authHeader }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "POST" && pathname === "/api/releases/submit") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await submitReleaseHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "POST" && pathname === "/api/releases/mark-pending") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await markReleasePendingHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "POST" && pathname === "/api/payments/verify-lenco") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await verifyLencoPaymentHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "POST" && pathname === "/api/emails/claim-instructions") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await sendClaimInstructionsHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "POST" && pathname === "/api/emails/playlist-submission") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await notifyPlaylistSubmissionHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "POST" && pathname === "/api/emails/playlist-status") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await notifyPlaylistStatusHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "POST" && pathname === "/api/admin/payouts/complete") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await completePayoutHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "POST" && pathname === "/api/admin/wallets/credit") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await creditWalletHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "GET" && pathname === "/api/admin/releases") {
      const res = await listAdminReleasesHandler({ authorizationHeader: authHeader }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "POST" && pathname === "/api/admin/releases/review") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await reviewAdminReleaseHandler(
        { authorizationHeader: authHeader, body: parsed.data },
        env
      );
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "POST" && pathname === "/api/admin/premium/approve") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await approvePremiumHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (request.method === "POST" && (pathname === "/api/webhooks/once" || pathname === "/api/webhooks/distribution")) {
      const rawBuf = Buffer.from(await request.arrayBuffer());
      let parsedBody: unknown = {};
      try {
        parsedBody = JSON.parse(rawBuf.toString("utf8"));
      } catch {
        parsedBody = {};
      }
      const headers: Record<string, string | string[] | undefined> = {};
      request.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });
      const res = await processOnceWebhook({ rawBody: rawBuf, parsedBody, headers }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }

    if (pathname.startsWith("/api/once")) {
      const subPath = pathname.slice("/api/once".length) || "/";
      const onceRes = await onceEdgeRouter.handleFetch(request, subPath);
      if (onceRes) {
        const clonedHeaders = new Headers(onceRes.headers);
        for (const [k, v] of Object.entries(corsHeaders)) {
          clonedHeaders.set(k, v);
        }
        return new Response(onceRes.body, {
          status: onceRes.status,
          headers: clonedHeaders,
        });
      }
    }

    return jsonResponse(404, { error: "API route not found" }, corsHeaders);
  } catch (err: any) {
    console.error(`[${options?.runtimeName || "API"}] Unhandled API error:`, err?.message || err);
    return jsonResponse(500, { error: "Internal server error" }, corsHeaders);
  }
}
