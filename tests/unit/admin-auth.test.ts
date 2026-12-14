import { describe, it, expect, vi } from "vitest";
import express from "express";
import http from "http";
import { createAdminAuthRouter, timingSafeMatch } from "../../server/adminAuth";

async function withTestServer<T>(
  env: { adminEmail?: string; adminPassword?: string },
  opts: {
    isConfigured?: () => boolean;
    ensureAdminAccount?: (email: string, password: string) => Promise<{ id: string; email: string }>;
  },
  fn: (baseUrl: string) => Promise<T>
): Promise<T> {
  const app = express();
  app.use(express.json());
  app.use(
    "/api/auth",
    createAdminAuthRouter({
      getEnv: () => env,
      isConfigured: opts.isConfigured ?? (() => false),
      ensureAdminAccount:
        opts.ensureAdminAccount ??
        (async (email) => ({ id: "admin-1", email })),
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    return await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function postAdminLogin(baseUrl: string, body: unknown) {
  const res = await fetch(`${baseUrl}/api/auth/admin-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  return { status: res.status, body: json };
}

describe("Admin Auth Login Bridge", () => {
  it("compares strings in constant time via timingSafeMatch", () => {
    expect(timingSafeMatch("secret-pass", "secret-pass")).toBe(true);
    expect(timingSafeMatch("secret-pass", "wrong-pass")).toBe(false);
    expect(timingSafeMatch("short", "much-longer-secret")).toBe(false);
  });

  it("returns adminMatched: false when env credentials are not configured", async () => {
    await withTestServer({}, {}, async (baseUrl) => {
      const res = await postAdminLogin(baseUrl, {
        email: "admin@zedbute.com",
        password: "some-password",
      });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ adminMatched: false });
    });
  });

  it("returns adminMatched: false when password or email does not match", async () => {
    await withTestServer(
      { adminEmail: "admin@zedbute.com", adminPassword: "correct-horse-battery" },
      {},
      async (baseUrl) => {
        const wrongPass = await postAdminLogin(baseUrl, {
          email: "admin@zedbute.com",
          password: "wrong-password",
        });
        expect(wrongPass.status).toBe(200);
        expect(wrongPass.body).toEqual({ adminMatched: false });

        const wrongEmail = await postAdminLogin(baseUrl, {
          email: "artist@zedbute.com",
          password: "correct-horse-battery",
        });
        expect(wrongEmail.status).toBe(200);
        expect(wrongEmail.body).toEqual({ adminMatched: false });
      }
    );
  });

  it("returns 503 provisioning guidance when credentials match but Neon env vars are missing", async () => {
    await withTestServer(
      { adminEmail: "admin@zedbute.com", adminPassword: "correct-horse-battery" },
      { isConfigured: () => false },
      async (baseUrl) => {
        const res = await postAdminLogin(baseUrl, {
          email: "ADMIN@ZEDBUTE.COM",
          password: "correct-horse-battery",
        });
        expect(res.status).toBe(503);
        expect(res.body.adminMatched).toBe(true);
        expect(res.body.provisioned).toBe(false);
        expect(res.body.error).toContain("NEON_URL");
        expect(res.body.error).toContain("DATABASE_URL");
      }
    );
  });

  it("provisions Neon Auth admin account and role when credentials match", async () => {
    const ensureAdminAccount = vi.fn(async (email: string) => ({
      id: "new-admin-id",
      email,
    }));

    await withTestServer(
      { adminEmail: "admin@zedbute.com", adminPassword: "correct-horse-battery" },
      { isConfigured: () => true, ensureAdminAccount },
      async (baseUrl) => {
        const res = await postAdminLogin(baseUrl, {
          email: " Admin@Zedbute.com ",
          password: "correct-horse-battery",
        });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ adminMatched: true, provisioned: true });
        expect(ensureAdminAccount).toHaveBeenCalledWith(
          "admin@zedbute.com",
          "correct-horse-battery"
        );
      }
    );
  });

  it("returns 500 when Neon provisioning throws", async () => {
    const ensureAdminAccount = vi.fn(async () => {
      throw new Error("DB unreachable");
    });

    await withTestServer(
      { adminEmail: "admin@zedbute.com", adminPassword: "correct-horse-battery" },
      { isConfigured: () => true, ensureAdminAccount },
      async (baseUrl) => {
        const res = await postAdminLogin(baseUrl, {
          email: "admin@zedbute.com",
          password: "correct-horse-battery",
        });
        expect(res.status).toBe(500);
        expect(res.body).toEqual(
          expect.objectContaining({
            adminMatched: true,
            provisioned: false,
          })
        );
      }
    );
  });

  it("rejects invalid payload format with 400 and enforces rate limiting", async () => {
    await withTestServer({}, {}, async (baseUrl) => {
      const bad = await postAdminLogin(baseUrl, { email: 123, password: null });
      expect(bad.status).toBe(400);

      for (let i = 0; i < 29; i++) {
        await postAdminLogin(baseUrl, { email: "a@b.com", password: "pass" });
      }
      const limited = await postAdminLogin(baseUrl, { email: "a@b.com", password: "pass" });
      expect(limited.status).toBe(429);
    });
  });
});
