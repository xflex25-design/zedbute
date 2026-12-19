import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onceApi } from "../../src/services/onceApi";
import vercelApiHandler from "../../api/index";

describe("onceApi response parsing", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not throw 'body stream already read' on non-JSON 405 HTML responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("<!doctype html><html><body>Method Not Allowed</body></html>", {
        status: 405,
        statusText: "Method Not Allowed",
        headers: { "Content-Type": "text/html" },
      })
    );

    await expect(
      onceApi.validateRelease({ release: { title: "I'm lost" }, tracks: [] })
    ).rejects.toMatchObject({
      message: "API endpoint unavailable (HTTP 405).",
      status: 405,
    });
  });

  it("surfaces a clean error when a 200 response returns HTML instead of JSON", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("<!doctype html><html><body><div id='root'></div></body></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      })
    );

    await expect(
      onceApi.validateRelease({ release: { title: "I'm lost" }, tracks: [] })
    ).rejects.toMatchObject({
      message: "API endpoint returned HTML instead of JSON (HTTP 200). Ensure backend /api routes are deployed.",
      status: 200,
      code: "NON_JSON_RESPONSE",
    });
  });

  it("preserves structured JSON error metadata on failed responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Missing cover art", code: "MISSING_FIELDS" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })
    );

    await expect(
      onceApi.validateRelease({ release: { title: "I'm lost" }, tracks: [] })
    ).rejects.toMatchObject({
      message: "Missing cover art",
      status: 400,
      code: "MISSING_FIELDS",
    });
  });
});

describe("Vercel api/index handler", () => {
  it("reconstructs rewritten __zedbute_path routes and returns JSON for /api/health", async () => {
    const req = new EventEmitter() as IncomingMessage;
    req.method = "GET";
    req.url = "/api/index?__zedbute_path=health";
    req.headers = {
      ":method": "GET",
      ":path": "/api/health",
      host: "www.zedbute.com",
      "x-forwarded-proto": "https",
      "transfer-encoding": "chunked",
      "content-length": "999",
    };

    const headers = new Map<string, string | number | readonly string[]>();
    let responseBody = "";
    const res = {
      statusCode: 0,
      setHeader(name: string, value: string | number | readonly string[]) {
        headers.set(name.toLowerCase(), value);
      },
      end(chunk?: Buffer | string) {
        if (chunk) {
          responseBody += typeof chunk === "string" ? chunk : chunk.toString("utf8");
        }
      },
    } as unknown as ServerResponse;

    await vercelApiHandler(req, res);

    expect(res.statusCode).toBe(200);
    expect(String(headers.get("content-type"))).toContain("application/json");
    const parsed = JSON.parse(responseBody);
    expect(parsed.status).toBe("ok");
    expect(parsed.runtime).toBe("vercel-serverless-function");
  });
});
