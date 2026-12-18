import crypto from "node:crypto";
import express, { type Request, type Response, type Router } from "express";
import {
  authenticateBearerToken,
  deriveNeonEndpoints,
  getNeonSql,
  isValidUuid,
  resolveNeonUrl,
} from "./neon";
import { getEnvVar, getAllowedOrigins, type RuntimeEnv } from "./runtimeEnv";
import {
  clearSessionCookie,
  extractRequestAuthToken,
  handleLocalLogin,
  handleLocalSession,
  handleLocalSignup,
  handleLocalUpdateUser,
  setSessionCookie,
} from "./localAuth";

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
  ensureAdminAccount: (
    email: string,
    password: string,
    origin?: string
  ) => Promise<AdminUserProvisionResult>;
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

function resolveAuthRequestOrigin(origin?: string, env?: RuntimeEnv): string {
  if (origin) {
    try {
      return new URL(origin).origin;
    } catch {
      // ignore invalid origin
    }
  }
  const appUrl = getEnvVar("APP_URL", env)
    .split(",")[0]
    ?.trim();
  if (appUrl) {
    try {
      return new URL(appUrl).origin;
    } catch {
      // ignore invalid APP_URL
    }
  }
  return "https://www.zedbute.com";
}

export async function provisionNeonAdminAccount(
  email: string,
  password: string,
  env?: RuntimeEnv,
  origin?: string
): Promise<AdminUserProvisionResult> {
  const sql = getNeonSql(env);
  const endpoints = deriveNeonEndpoints(resolveNeonUrl(env));

  if (!sql || !endpoints) {
    throw new Error("Server requires NEON_URL and DATABASE_URL to provision the admin account.");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const effectiveOrigin = resolveAuthRequestOrigin(origin, env);
  const authHeaders = {
    "Content-Type": "application/json",
    Origin: effectiveOrigin,
  };

  const existingUsers = await sql`
    SELECT id::text AS id, email
    FROM neon_auth."user"
    WHERE lower(email) = ${normalizedEmail}
    LIMIT 1
  `;

  let userId = existingUsers[0]?.id ? String(existingUsers[0].id) : "";
  let signUpErrorMsg = "";

  if (!userId) {
    const signUpRes = await fetch(`${endpoints.auth}/sign-up/email`, {
      method: "POST",
      headers: authHeaders,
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
    } else {
      const errBody = (await signUpRes.json().catch(() => null)) as
        | { message?: string; error?: string; code?: string }
        | null;
      signUpErrorMsg = errBody?.message || errBody?.error || `HTTP ${signUpRes.status}`;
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

    // Fallback: create user + credential account directly in neon_auth if sign-up endpoint blocked it
    if (!userId) {
      try {
        const createdUser = await sql`
          INSERT INTO neon_auth."user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
          VALUES (gen_random_uuid(), 'ZedBute Admin', ${normalizedEmail}, TRUE, now(), now())
          RETURNING id::text AS id
        `;
        if (createdUser[0]?.id) {
          userId = String(createdUser[0].id);
          const newHash = hashBetterAuthScrypt(password);
          await sql`
            INSERT INTO neon_auth."account" (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
            VALUES (gen_random_uuid(), ${userId}, 'credential', ${userId}::uuid, ${newHash}, now(), now())
          `;
        }
      } catch (sqlFallbackErr: any) {
        const extra = signUpErrorMsg ? ` (Neon Auth: ${signUpErrorMsg})` : "";
        throw new Error(
          `Failed creating admin account in Neon Auth${extra}: ${sqlFallbackErr?.message || sqlFallbackErr}`
        );
      }
    }
  } else {
    // Verify current password works via Neon Auth; if rotated in env or account row missing, sync credential hash
    const signInTest = await fetch(`${endpoints.auth}/sign-in/email`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ email: normalizedEmail, password }),
    });
    if (!signInTest.ok) {
      const newHash = hashBetterAuthScrypt(password);
      const updatedAcc = await sql`
        UPDATE neon_auth."account"
        SET password = ${newHash}, "updatedAt" = now()
        WHERE "userId"::text = ${userId} AND "providerId" = 'credential'
        RETURNING id
      `;
      if (updatedAcc.length === 0) {
        await sql`
          INSERT INTO neon_auth."account" (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
          VALUES (gen_random_uuid(), ${userId}, 'credential', ${userId}::uuid, ${newHash}, now(), now())
        `;
      }
      const verifyRetry = await fetch(`${endpoints.auth}/sign-in/email`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ email: normalizedEmail, password }),
      });
      if (!verifyRetry.ok) {
        const retryErr = (await verifyRetry.json().catch(() => null)) as
          | { message?: string; error?: string }
          | null;
        const msg = retryErr?.message || retryErr?.error || `HTTP ${verifyRetry.status}`;
        throw new Error(`Neon Auth rejected admin sign-in (${msg})`);
      }
    }
  }

  if (!userId || !isValidUuid(userId)) {
    throw new Error(
      signUpErrorMsg
        ? `Failed locating or provisioning Neon Auth admin user ID (${signUpErrorMsg})`
        : "Failed locating or provisioning Neon Auth admin user ID"
    );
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

  await sql`
    DO $$
    BEGIN
      BEGIN
        GRANT SELECT ON TABLE public.user_roles TO authenticated, anon, public;
      EXCEPTION WHEN OTHERS THEN NULL;
      END;
    END $$;
  `.catch(() => undefined);

  return { id: userId, email: normalizedEmail };
}

const defaultDeps: AdminAuthDeps = {
  getEnv: () => ({
    adminEmail: getEnvVar("ADMIN_EMAIL"),
    adminPassword: getEnvVar("ADMIN_PASSWORD"),
  }),
  isConfigured: () => Boolean(getNeonSql() && deriveNeonEndpoints(resolveNeonUrl())),
  ensureAdminAccount: (email, password, origin) =>
    provisionNeonAdminAccount(email, password, undefined, origin),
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
  params: { clientIp: string; origin?: string; body: unknown },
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
    if (params.origin) {
      await deps.ensureAdminAccount(configuredEmail, configuredPassword, params.origin);
    } else {
      await deps.ensureAdminAccount(configuredEmail, configuredPassword);
    }
    return { status: 200, body: { adminMatched: true, provisioned: true } };
  } catch (err: any) {
    console.error("[AdminAuth] Failed provisioning admin session:", err?.message || err);
    return {
      status: 500,
      body: {
        adminMatched: true,
        provisioned: false,
        error: err?.message || "Unable to prepare admin account right now. Please try again.",
      },
    };
  }
}

export async function handleAdminStatus(
  authorizationHeader?: string | null,
  env?: RuntimeEnv
): Promise<{ status: number; body: Record<string, unknown> }> {
  const auth = await authenticateBearerToken(authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error, isAdmin: false } };
  }
  return {
    status: 200,
    body: {
      isAdmin: auth.user.isAdmin,
      userId: auth.user.id,
    },
  };
}

export function createAdminAuthRouter(deps: AdminAuthDeps = defaultDeps): Router {
  const router = express.Router();
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();

  router.post("/admin-login", async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    const origin =
      (typeof req.headers.origin === "string" && req.headers.origin) ||
      (typeof req.headers.referer === "string" && req.headers.referer) ||
      undefined;
    const result = await handleAdminLogin(
      { clientIp, origin, body: req.body },
      deps,
      rateBuckets
    );
    return res.status(result.status).json(result.body);
  });

  router.get("/admin-status", async (req: Request, res: Response) => {
    const token = extractRequestAuthToken(req);
    const authHeader = req.headers.authorization || (token ? `Bearer ${token}` : undefined);
    const result = await handleAdminStatus(authHeader);
    return res.status(result.status).json(result.body);
  });

  router.post("/signup", async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    const result = await handleLocalSignup({ clientIp, body: req.body });
    if (result.token) {
      setSessionCookie(req, res, result.token);
    }
    return res.status(result.status).json(result.body);
  });

  router.post("/login", async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    const result = await handleLocalLogin({ clientIp, body: req.body });
    if (result.token) {
      setSessionCookie(req, res, result.token);
    }
    return res.status(result.status).json(result.body);
  });

  router.get("/session", async (req: Request, res: Response) => {
    const token = extractRequestAuthToken(req);
    const result = await handleLocalSession(token);
    return res.status(result.status).json(result.body);
  });

  router.post("/logout", (req: Request, res: Response) => {
    const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
    if (origin && !getAllowedOrigins(origin).includes(origin)) {
      return res.status(403).json({ error: "Origin not allowed" });
    }
    clearSessionCookie(req, res);
    return res.status(200).json({ ok: true });
  });

  router.post("/update-user", async (req: Request, res: Response) => {
    const token = extractRequestAuthToken(req);
    const result = await handleLocalUpdateUser({ token, body: req.body });
    if (result.token) {
      setSessionCookie(req, res, result.token);
    }
    return res.status(result.status).json(result.body);
  });

  router.post("/reset-password", (_req: Request, res: Response) => {
    return res.status(503).json({
      error: "Password reset emails require Neon Auth (VITE_NEON_URL) or email delivery (RESEND_API_KEY) to be configured.",
    });
  });

  return router;
}

export const adminAuthRouter = createAdminAuthRouter();
