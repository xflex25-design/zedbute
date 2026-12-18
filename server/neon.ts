import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { getEnvVar, type RuntimeEnv } from "./runtimeEnv";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface VerifiedNeonUser {
  id: string;
  email?: string;
  jwt: string;
  isAdmin: boolean;
}

const sqlClientCache = new Map<string, NeonQueryFunction<false, false>>();
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export function isValidUuid(value: string | undefined | null): value is string {
  return Boolean(value && UUID_REGEX.test(value.trim()));
}

export function deriveNeonEndpoints(inputUrl: string): { auth: string; dataApi: string } | null {
  const safeInput = inputUrl.trim();
  if (!safeInput) return null;

  try {
    const parsed = new URL(safeInput);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const hostLabels = parsed.hostname.split(".");
    if (hostLabels.length < 3) return null;

    let baseLabels = hostLabels;
    let cleanPath = parsed.pathname
      .replace(/\/\.well-known\/.*$/i, "")
      .replace(/\/jwks\.json$/i, "")
      .replace(/\/+$/, "");

    if (hostLabels[1] === "neonauth") {
      baseLabels = [hostLabels[0], ...hostLabels.slice(2)];
      cleanPath = cleanPath.replace(/\/auth$/i, "");
    } else if (hostLabels[1] === "apirest") {
      baseLabels = [hostLabels[0], ...hostLabels.slice(2)];
      cleanPath = cleanPath.replace(/\/rest\/v1$/i, "");
    } else {
      cleanPath = cleanPath.replace(/\/(auth|rest\/v1)$/i, "");
    }

    const [first, ...rest] = baseLabels;
    const port = parsed.port ? `:${parsed.port}` : "";
    const authHost = [first, "neonauth", ...rest].join(".");
    const dataApiHost = [first, "apirest", ...rest].join(".");

    return {
      auth: `${parsed.protocol}//${authHost}${port}${cleanPath}/auth`,
      dataApi: `${parsed.protocol}//${dataApiHost}${port}${cleanPath}/rest/v1`,
    };
  } catch {
    return null;
  }
}

export function resolveNeonUrl(env?: RuntimeEnv): string {
  return getEnvVar("NEON_URL", env) || getEnvVar("VITE_NEON_URL", env);
}

export function resolveDatabaseUrl(env?: RuntimeEnv): string {
  return getEnvVar("DATABASE_URL", env) || getEnvVar("NEON_DATABASE_URL", env);
}

export function getNeonSql(env?: RuntimeEnv): NeonQueryFunction<false, false> | null {
  const dbUrl = resolveDatabaseUrl(env);
  if (!dbUrl || !/^postgres(ql)?:\/\//i.test(dbUrl)) {
    return null;
  }

  let cached = sqlClientCache.get(dbUrl);
  if (!cached) {
    cached = neon(dbUrl);
    sqlClientCache.set(dbUrl, cached);
  }
  return cached;
}

function getJwksClient(jwksUrl: string) {
  let cached = jwksCache.get(jwksUrl);
  if (!cached) {
    cached = createRemoteJWKSet(new URL(jwksUrl));
    jwksCache.set(jwksUrl, cached);
  }
  return cached;
}

async function verifyJwtViaJwks(
  token: string,
  authBaseUrl: string
): Promise<{ id: string; email?: string } | null> {
  if (token.split(".").length !== 3) return null;

  const candidates = [
    `${authBaseUrl}/.well-known/jwks.json`,
    `${authBaseUrl}/jwks.json`,
  ];

  for (const jwksUrl of candidates) {
    try {
      const jwks = getJwksClient(jwksUrl);
      const { payload } = await jwtVerify(token, jwks);
      const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
      if (sub) {
        return {
          id: sub,
          email: typeof payload.email === "string" ? payload.email : undefined,
        };
      }
    } catch {
      // Try fallback JWKS path or Better Auth session verification
    }
  }

  return null;
}

async function verifyTokenViaSessionEndpoint(
  token: string,
  authBaseUrl: string
): Promise<{ id: string; email?: string } | null> {
  try {
    const res = await fetch(`${authBaseUrl}/get-session`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as
      | { user?: { id?: string; email?: string } }
      | null;
    const id = data?.user?.id?.trim();
    if (!id) return null;
    return {
      id,
      email: typeof data?.user?.email === "string" ? data.user.email : undefined,
    };
  } catch {
    return null;
  }
}

export async function isUserAdminInDb(
  userId: string,
  env?: RuntimeEnv,
  email?: string
): Promise<boolean> {
  const sql = getNeonSql(env);
  if (!sql) return false;

  if (isValidUuid(userId)) {
    try {
      const rows = await sql`
        SELECT 1
        FROM public.user_roles
        WHERE user_id = ${userId}::uuid
          AND role = 'admin'
        LIMIT 1
      `;
      if (rows.length > 0) return true;
    } catch {
      // Continue to email-based lookup
    }
  }

  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (normalizedEmail) {
    try {
      const profileRows = await sql`
        SELECT 1
        FROM public.user_roles ur
        JOIN public.profiles p ON p.id = ur.user_id
        WHERE lower(p.email) = ${normalizedEmail}
          AND ur.role = 'admin'
        LIMIT 1
      `;
      if (profileRows.length > 0) return true;
    } catch {
      // Ignore if profiles table unavailable
    }

    try {
      const neonRows = await sql`
        SELECT 1
        FROM public.user_roles ur
        JOIN neon_auth."user" nu ON nu.id = ur.user_id
        WHERE lower(nu.email) = ${normalizedEmail}
          AND ur.role = 'admin'
        LIMIT 1
      `;
      if (neonRows.length > 0) return true;
    } catch {
      // Ignore if neon_auth schema unavailable
    }
  }

  return false;
}

export async function authenticateBearerToken(
  authHeader: string | undefined | null,
  env?: RuntimeEnv
): Promise<
  | { ok: true; user: VerifiedNeonUser }
  | { ok: false; status: number; error: string }
> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Authentication required" };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return { ok: false, status: 401, error: "Missing bearer session token" };
  }

  const neonUrl = resolveNeonUrl(env);
  const endpoints = deriveNeonEndpoints(neonUrl);
  if (!endpoints) {
    const { verifyLocalAuthToken } = await import("./localAuth");
    const localVerified = await verifyLocalAuthToken(token, env);
    if (!localVerified) {
      return { ok: false, status: 401, error: "Invalid or expired user session" };
    }
    const configuredAdminEmail = getEnvVar("ADMIN_EMAIL", env).trim().toLowerCase();
    const isAdmin =
      localVerified.isAdmin ||
      (Boolean(configuredAdminEmail) && localVerified.email === configuredAdminEmail) ||
      (await isUserAdminInDb(localVerified.id, env, localVerified.email));
    return {
      ok: true,
      user: {
        id: localVerified.id,
        email: localVerified.email,
        jwt: token,
        isAdmin,
      },
    };
  }

  let verified = await verifyJwtViaJwks(token, endpoints.auth);
  if (!verified) {
    verified = await verifyTokenViaSessionEndpoint(token, endpoints.auth);
  }

  if (!verified) {
    return { ok: false, status: 401, error: "Invalid or expired user session" };
  }

  const isAdmin = await isUserAdminInDb(verified.id, env);

  return {
    ok: true,
    user: {
      id: verified.id,
      email: verified.email,
      jwt: token,
      isAdmin,
    },
  };
}
