import crypto from "node:crypto";
import express, { type Request, type Response, type Router } from "express";
import { deriveNeonEndpoints, getNeonSql, isValidUuid, resolveNeonUrl } from "./neon";
import { getEnvVar, type RuntimeEnv } from "./runtimeEnv";

const MAX_REQUESTS_PER_WINDOW = 30;
const RATE_WINDOW_MS = 15 * 60 * 1000;

export interface AdminUserProvisionResult {
  id: string;
  email: string;
}

export interface AdminAuthDeps {
  getEnv: () => {
    adminEmail?: string;
    adminPassword?: string;
  };
  isConfigured: () => boolean;
  ensureAdminAccount: (email: string, password: string) => Promise<AdminUserProvisionResult>;
}

function hashBetterAuthScrypt(password: string): string {
  const saltHex = crypto.randomBytes(16).toString("hex");
  const key = crypto.scryptSync(password.normalize("NFKC"), saltHex, 64, {
    N: 16384,
    r: 16,
    p: 1,
    maxmem: 128 * 16384 * 16 * 2,
  });
  return `${saltHex}:${key.toString("hex")}`;
}

export async function provisionNeonAdminAccount(
  email: string,
  password: string,
  env?: RuntimeEnv
): Promise<AdminUserProvisionResult> {
  const sql = getNeonSql(env);
  const endpoints = deriveNeonEndpoints(resolveNeonUrl(env));

  if (!sql || !endpoints) {
    throw new Error("Server requires NEON_URL and DATABASE_URL to provision the admin account.");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUsers = await sql`
    SELECT id::text AS id, email
    FROM neon_auth."user"
    WHERE lower(email) = ${normalizedEmail}
    LIMIT 1
  `;

  let userId = existingUsers[0]?.id ? String(existingUsers[0].id) : "";

  if (!userId) {
    const signUpRes = await fetch(`${endpoints.auth}/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: normalizedEmail,
        password,
        name: "ZedBute Admin",
      }),
    });

    if (signUpRes.ok) {
      const signUpData = (await signUpRes.json().catch(() => null)) as
        | { user?: { id?: string } }
        | null;
      if (signUpData?.user?.id) {
        userId = String(signUpData.user.id);
      }
    }

    if (!userId) {
      const retryLookup = await sql`
        SELECT id::text AS id
        FROM neon_auth."user"
        WHERE lower(email) = ${normalizedEmail}
        LIMIT 1
      `;
      if (retryLookup[0]?.id) {
        userId = String(retryLookup[0].id);
      }
    }
  } else {
    // Verify current password works via Neon Auth; if rotated in env, sync credential hash
    const signInTest = await fetch(`${endpoints.auth}/sign-in/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: normalizedEmail, password }),
    });
    if (!signInTest.ok) {
      const newHash = hashBetterAuthScrypt(password);
      await sql`
        UPDATE neon_auth."account"
        SET password = ${newHash}, "updatedAt" = now()
        WHERE "userId"::text = ${userId} AND "providerId" = 'credential'
      `;
    }
  }

  if (!userId || !isValidUuid(userId)) {
    throw new Error("Failed locating or provisioning Neon Auth admin user ID");
  }

  await sql`
    UPDATE neon_auth."user"
    SET "emailVerified" = TRUE, "updatedAt" = now()
    WHERE id::text = ${userId}
  `.catch(() => undefined);

  await sql`
    INSERT INTO public.profiles (id, email, full_name)
    VALUES (${userId}::uuid, ${normalizedEmail}, 'ZedBute Admin')
    ON CONFLICT (id) DO NOTHING
  `.catch(() => undefined);

  await sql`
    INSERT INTO public.user_roles (user_id, role)
    VALUES (${userId}::uuid, 'admin')
    ON CONFLICT (user_id, role) DO NOTHING
  `;

  return { id: userId, email: normalizedEmail };
}

const defaultDeps: AdminAuthDeps = {
  getEnv: () => ({
    adminEmail: getEnvVar("ADMIN_EMAIL"),
    adminPassword: getEnvVar("ADMIN_PASSWORD"),
  }),
  isConfigured: () => Boolean(getNeonSql() && deriveNeonEndpoints(resolveNeonUrl())),
  ensureAdminAccount: (email, password) => provisionNeonAdminAccount(email, password),
};

export function timingSafeMatch(candidate: string, expected: string): boolean {
  const candidateDigest = crypto.createHash("sha256").update(candidate, "utf8").digest();
  const expectedDigest = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}

const sharedRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(
  buckets: Map<string, { count: number; resetAt: number }>,
  ip: string
): boolean {
  const now = Date.now();
  if (buckets.size > 1000) {
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }
  const existing = buckets.get(ip);
  if (!existing || existing.resetAt <= now) {
    buckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (existing.count >= MAX_REQUESTS_PER_WINDOW) {
    return false;
  }
  existing.count += 1;
  return true;
}

export async function handleAdminLogin(
  params: { clientIp: string; body: unknown },
  deps: AdminAuthDeps = defaultDeps,
  buckets: Map<string, { count: number; resetAt: number }> = sharedRateBuckets
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!checkRateLimit(buckets, params.clientIp || "unknown")) {
    return {
      status: 429,
      body: { error: "Too many login attempts. Please try again later." },
    };
  }

  const bodyObj =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : {};
  const rawEmail = bodyObj.email;
  const rawPassword = bodyObj.password;

  if (
    typeof rawEmail !== "string" ||
    typeof rawPassword !== "string" ||
    rawEmail.length > 255 ||
    rawPassword.length > 200
  ) {
    return { status: 400, body: { error: "Invalid email or password format" } };
  }

  const normalizedEmail = rawEmail.trim().toLowerCase();
  const { adminEmail, adminPassword } = deps.getEnv();
  const configuredEmail = typeof adminEmail === "string" ? adminEmail.trim().toLowerCase() : "";
  const configuredPassword = typeof adminPassword === "string" ? adminPassword : "";

  if (!configuredEmail || !configuredPassword) {
    return { status: 200, body: { adminMatched: false } };
  }

  const emailMatches = timingSafeMatch(normalizedEmail, configuredEmail);
  const passwordMatches = timingSafeMatch(rawPassword, configuredPassword);

  if (!emailMatches || !passwordMatches) {
    return { status: 200, body: { adminMatched: false } };
  }

  if (!deps.isConfigured()) {
    return {
      status: 503,
      body: {
        adminMatched: true,
        provisioned: false,
        error: "Server requires NEON_URL and DATABASE_URL to provision the admin account automatically.",
      },
    };
  }

  try {
    await deps.ensureAdminAccount(configuredEmail, configuredPassword);
    return { status: 200, body: { adminMatched: true, provisioned: true } };
  } catch (err: any) {
    console.error("[AdminAuth] Failed provisioning admin session:", err?.message || err);
    return {
      status: 500,
      body: {
        adminMatched: true,
        provisioned: false,
        error: "Unable to prepare admin account right now. Please try again.",
      },
    };
  }
}

export function createAdminAuthRouter(deps: AdminAuthDeps = defaultDeps): Router {
  const router = express.Router();
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();

  router.post("/admin-login", async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    const result = await handleAdminLogin({ clientIp, body: req.body }, deps, rateBuckets);
    return res.status(result.status).json(result.body);
  });

  return router;
}

export const adminAuthRouter = createAdminAuthRouter();
