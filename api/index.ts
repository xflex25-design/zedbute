import type { IncomingMessage, ServerResponse } from "node:http";
import { Buffer } from "node:buffer";
import { handleEdgeApiRequest } from "../server/edgeApiHandler";
import type { RuntimeEnv } from "../server/runtimeEnv";

export const config = {
  api: {
    bodyParser: false,
  },
};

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
  const proto = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader) || "https";
  const hostHeader = req.headers["x-forwarded-host"] || req.headers.host;
  const host = (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader) || "www.zedbute.com";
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
  const method = (req.method || "GET").toUpperCase();
  const fullUrl = buildRequestUrl(req);

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(key, item);
      }
    } else {
      headers.set(key, value);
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
    res.setHeader(key, value);
  });

  const responseBuffer = Buffer.from(await webResponse.arrayBuffer());
  res.end(responseBuffer);
}
