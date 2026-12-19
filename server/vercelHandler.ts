import type { IncomingMessage, ServerResponse } from "node:http";
import { Buffer } from "node:buffer";
import { handleEdgeApiRequest } from "./edgeApiHandler";
import type { RuntimeEnv } from "./runtimeEnv";

export const config = {
  api: {
    bodyParser: false,
  },
};

const SKIP_REQUEST_HEADERS = new Set([
  "content-length",
  "transfer-encoding",
  "expect",
]);

const SKIP_RESPONSE_HEADERS = new Set([
  "content-encoding",
  "transfer-encoding",
  "content-length",
]);

function readRawBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer | string) => {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function buildRequestUrl(req: IncomingMessage): string {
  const protoHeader = req.headers["x-forwarded-proto"];
  const proto = ((Array.isArray(protoHeader) ? protoHeader[0] : protoHeader) || "https").split(",")[0].trim();
  const hostHeader = req.headers["x-forwarded-host"] || req.headers.host;
  const host = ((Array.isArray(hostHeader) ? hostHeader[0] : hostHeader) || "www.zedbute.com").split(",")[0].trim();
  const url = new URL(req.url || "/api", `${proto}://${host}`);

  const matchedPath = url.searchParams.get("__zedbute_path");
  if (matchedPath !== null) {
    url.searchParams.delete("__zedbute_path");
    const cleaned = matchedPath.replace(/^\/+/, "");
    url.pathname = cleaned ? `/api/${cleaned}` : "/api";
  }

  return url.toString();
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const method = (req.method || "GET").toUpperCase();
    const fullUrl = buildRequestUrl(req);

    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      const lowerKey = key.toLowerCase();
      if (lowerKey.startsWith(":") || SKIP_REQUEST_HEADERS.has(lowerKey)) continue;
      try {
        if (Array.isArray(value)) {
          for (const item of value) {
            headers.append(key, item);
          }
        } else {
          headers.set(key, value);
        }
      } catch {
        // Ignore non-standard/invalid headers that Web Fetch Headers rejects
      }
    }

    let body: Uint8Array | undefined;
    if (method !== "GET" && method !== "HEAD") {
      const raw = await readRawBody(req);
      if (raw.length > 0) {
        body = new Uint8Array(raw);
      }
    }

    const webRequest = new Request(fullUrl, {
      method,
      headers,
      ...(body ? { body } : {}),
    });

    const webResponse = await handleEdgeApiRequest(webRequest, process.env as RuntimeEnv, {
      runtimeName: "vercel-serverless-function",
      clientIpHeader: "x-real-ip",
    });

    res.statusCode = webResponse.status;
    webResponse.headers.forEach((value, key) => {
      const lowerKey = key.toLowerCase();
      if (SKIP_RESPONSE_HEADERS.has(lowerKey) || lowerKey === "set-cookie") return;
      res.setHeader(key, value);
    });

    const getSetCookie = (webResponse.headers as { getSetCookie?: () => string[] }).getSetCookie;
    if (typeof getSetCookie === "function") {
      const cookies = getSetCookie.call(webResponse.headers);
      if (cookies.length > 0) {
        res.setHeader("set-cookie", cookies);
      }
    }

    const responseBuffer = Buffer.from(await webResponse.arrayBuffer());
    if (responseBuffer.length > 0 && method !== "HEAD") {
      res.setHeader("content-length", responseBuffer.length);
    }
    res.end(method === "HEAD" ? undefined : responseBuffer);
  } catch (err: any) {
    console.error("[Vercel API] Unhandled request error:", err?.message || err);
    if (!res.headersSent) {
      const payload = Buffer.from(
        JSON.stringify({
          error: "Internal server error",
          message: err?.message ? String(err.message) : "Unexpected API failure",
        })
      );
      res.statusCode = 500;
      res.setHeader("content-type", "application/json");
      res.setHeader("content-length", payload.length);
      res.end(payload);
    } else {
      res.end();
    }
  }
}
