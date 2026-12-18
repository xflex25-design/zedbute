// @vitest-environment node
import { describe, it, expect } from "vitest";
import express from "express";
import http from "http";
import { createAdminAuthRouter } from "../../server/adminAuth";
import { verifyLocalAuthToken } from "../../server/localAuth";

async function withAuthServer<T>(fn: (baseUrl: string) => Promise<T>): Promise<T> {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", createAdminAuthRouter());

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

describe("Local Auth System", () => {
  it("registers a new user, rejects duplicates, rejects wrong password, and authenticates valid login + session", async () => {
    const email = `artist-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
    const password = "StrongPassword123!";

    await withAuthServer(async (baseUrl) => {
      // 1. Signup succeeds and returns signed JWT
      const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, fullName: "Chanda Mwanza" }),
      });
      const signupData = await signupRes.json();
      expect(signupRes.status).toBe(201);
      expect(signupData.session?.access_token).toBeTruthy();
      expect(signupData.user?.email).toBe(email);
      expect(signupData.user?.passwordHash).toBeUndefined();

      // 2. Duplicate signup fails with 409
      const dupRes = await fetch(`${baseUrl}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, fullName: "Chanda Mwanza" }),
      });
      expect(dupRes.status).toBe(409);

      // 3. Wrong password fails with 401
      const wrongRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: "WrongPassword999" }),
      });
      expect(wrongRes.status).toBe(401);

      // 4. Correct password succeeds with 200 and valid JWT
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const loginData = await loginRes.json();
      expect(loginRes.status).toBe(200);
      const token = loginData.session?.access_token as string;
      expect(token).toBeTruthy();

      // 5. Server verifies JWT and rejects tampered JWT
      const verified = await verifyLocalAuthToken(token);
      expect(verified?.email).toBe(email);
      expect(verified?.isAdmin).toBe(false);

      const tampered = await verifyLocalAuthToken(`${token}tamper`);
      expect(tampered).toBeNull();

      // 6. Session endpoint returns user when bearer token is supplied
      const sessionRes = await fetch(`${baseUrl}/api/auth/session`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const sessionData = await sessionRes.json();
      expect(sessionRes.status).toBe(200);
      expect(sessionData.user?.email).toBe(email);
    });
  });
});
