import { Buffer } from "node:buffer";

export interface UploadedFilePayload {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
  size: number;
}

export interface ApiRequest {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: any;
  rawBody?: Buffer;
  query: Record<string, string | undefined>;
  params: Record<string, string>;
  ip?: string;
  socket?: { remoteAddress?: string };
  file?: UploadedFilePayload;
}

export interface ApiResponse {
  status(code: number): ApiResponse;
  json(payload: unknown): void;
}

export type RouteHandler = (req: ApiRequest, res: ApiResponse) => unknown | Promise<unknown>;

interface RouteEntry {
  method: string;
  pattern: string;
  segments: string[];
  fileField?: string;
  handler: RouteHandler;
}

function matchPattern(patternSegments: string[], pathSegments: string[]): Record<string, string> | null {
  if (patternSegments.length !== pathSegments.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < patternSegments.length; i++) {
    const expected = patternSegments[i];
    const actual = pathSegments[i];
    if (expected.startsWith(":")) {
      params[expected.slice(1)] = decodeURIComponent(actual);
    } else if (expected !== actual) {
      return null;
    }
  }
  return params;
}

function normalizePath(rawPath: string): string {
  const clean = rawPath.split("?")[0].replace(/\/+$/, "");
  return clean || "/";
}

function toSegments(pathStr: string): string[] {
  const clean = normalizePath(pathStr);
  if (clean === "/") return [];
  return clean.slice(1).split("/");
}

export class EdgeRouter {
  private routes: RouteEntry[] = [];

  private addRoute(method: string, path: string, handler: RouteHandler, fileField?: string) {
    this.routes.push({
      method: method.toUpperCase(),
      pattern: normalizePath(path),
      segments: toSegments(path),
      fileField,
      handler,
    });
  }

  get(path: string, handler: RouteHandler) {
    this.addRoute("GET", path, handler);
  }

  post(path: string, handler: RouteHandler, options?: { fileField?: string }) {
    this.addRoute("POST", path, handler, options?.fileField);
  }

  delete(path: string, handler: RouteHandler) {
    this.addRoute("DELETE", path, handler);
  }

  private findMatch(method: string, path: string): { route: RouteEntry; params: Record<string, string> } | null {
    const upper = method.toUpperCase();
    const pathSegments = toSegments(path);
    for (const route of this.routes) {
      if (route.method !== upper) continue;
      const params = matchPattern(route.segments, pathSegments);
      if (params) {
        return { route, params };
      }
    }
    return null;
  }

  /**
   * Express-compatible middleware handler `(req, res, next)`.
   */
  middleware() {
    return async (expressReq: any, expressRes: any, next: () => void) => {
      const reqPath = normalizePath(expressReq.path || expressReq.url || "/");
      const match = this.findMatch(expressReq.method || "GET", reqPath);
      if (!match) {
        return next();
      }

      const query: Record<string, string | undefined> = {};
      if (expressReq.query && typeof expressReq.query === "object") {
        for (const [k, v] of Object.entries(expressReq.query)) {
          if (typeof v === "string") query[k] = v;
        }
      }

      const apiReq: ApiRequest = {
        method: expressReq.method,
        path: reqPath,
        headers: expressReq.headers || {},
        body: expressReq.body ?? {},
        rawBody: expressReq.rawBody,
        query,
        params: { ...(expressReq.params || {}), ...match.params },
        ip: expressReq.ip,
        socket: expressReq.socket,
        file: expressReq.file,
      };

      const apiRes: ApiResponse = {
        status(code: number) {
          expressRes.status(code);
          return apiRes;
        },
        json(payload: unknown) {
          if (!expressRes.headersSent) {
            expressRes.json(payload);
          }
        },
      };

      try {
        await match.route.handler(apiReq, apiRes);
      } catch (err: any) {
        if (!expressRes.headersSent) {
          expressRes.status(err?.status || 500).json({ error: err?.message || "Internal server error" });
        }
      }
    };
  }

  /**
   * Web Fetch API handler `(request, subPath)` for Cloudflare Pages Functions.
   */
  async handleFetch(request: Request, subPath: string): Promise<Response | null> {
    const reqPath = normalizePath(subPath);
    const match = this.findMatch(request.method, reqPath);
    if (!match) return null;

    const url = new URL(request.url);
    const query: Record<string, string | undefined> = {};
    url.searchParams.forEach((value, key) => {
      query[key] = value;
    });

    const headers: Record<string, string | string[] | undefined> = {};
    request.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    let body: any = {};
    let rawBody: Buffer | undefined;
    let file: UploadedFilePayload | undefined;

    if (!["GET", "HEAD"].includes(request.method.toUpperCase())) {
      const contentType = (request.headers.get("content-type") || "").toLowerCase();
      if (contentType.includes("multipart/form-data")) {
        const formData = await request.formData();
        const formFields: Record<string, string> = {};
        for (const [k, v] of formData.entries()) {
          if (typeof v === "string") {
            formFields[k] = v;
          } else if (match.route.fileField && k === match.route.fileField) {
            const arrBuf = await v.arrayBuffer();
            file = {
              originalname: v.name || "upload.bin",
              mimetype: v.type || "application/octet-stream",
              buffer: Buffer.from(arrBuf),
              size: arrBuf.byteLength,
            };
          }
        }
        body = formFields;
      } else {
        const arrBuf = await request.arrayBuffer();
        rawBody = Buffer.from(arrBuf);
        if (rawBody.length > 0) {
          if (contentType.includes("application/json")) {
            try {
              body = JSON.parse(rawBody.toString("utf8"));
            } catch {
              return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
                status: 400,
                headers: { "Content-Type": "application/json" },
              });
            }
          } else if (contentType.includes("application/x-www-form-urlencoded")) {
            const sp = new URLSearchParams(rawBody.toString("utf8"));
            const parsed: Record<string, string> = {};
            sp.forEach((val, key) => {
              parsed[key] = val;
            });
            body = parsed;
          }
        }
      }
    }

    let statusCode = 200;
    let responsePayload: unknown = { ok: true };
    let sent = false;

    const apiReq: ApiRequest = {
      method: request.method,
      path: reqPath,
      headers,
      body,
      rawBody,
      query,
      params: match.params,
      ip: request.headers.get("cf-connecting-ip") || undefined,
      file,
    };

    const apiRes: ApiResponse = {
      status(code: number) {
        statusCode = code;
        return apiRes;
      },
      json(payload: unknown) {
        responsePayload = payload;
        sent = true;
      },
    };

    try {
      const returned = await match.route.handler(apiReq, apiRes);
      if (!sent && returned && typeof returned === "object") {
        // Fallback if handler returned early without calling res.json
      }
      return new Response(JSON.stringify(responsePayload), {
        status: statusCode,
        headers: { "Content-Type": "application/json" },
      });
    } catch (err: any) {
      return new Response(
        JSON.stringify({ error: err?.message || "Internal server error" }),
        {
          status: err?.status || 500,
          headers: { "Content-Type": "application/json" },
        }
      );
    }
  }
}
