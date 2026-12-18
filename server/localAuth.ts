import crypto from "node:crypto";
import type { Request, Response } from "express";
import { SignJWT, jwtVerify } from "jose";
import { getNeonSql, isUserAdminInDb, isValidUuid } from "./neon";
import { getEnvVar, isNodeRuntime, type RuntimeEnv } from "./runtimeEnv";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SESSION_COOKIE_NAME = "zedbute_session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_AUTH_ATTEMPTS = 30;
const RATE_WINDOW_MS = 15 * 60 * 1000;

export interface LocalAuthUserRecord {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string;
  role: "user" | "admin";
  createdAt: string;
  updatedAt: string;
}

export interface LocalAuthSessionUser {
  id: string;
  email: string;
  user_metadata: {
    full_name: string;
    displayName: string;
    name: string;
  };
  app_metadata: {
    provider: "email";
    role: "user" | "admin";
  };
  created_at: string;
}

export interface LocalAuthSession {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  user: LocalAuthSessionUser;
}

// Ephemeral fallback signing secret generated once per server process if env keys are unset
const EPHEMERAL_JWT_SECRET = new Uint8Array(crypto.randomBytes(32));

function getJwtSecretBytes(env?: RuntimeEnv): Uint8Array {
  const configured =
    getEnvVar("AUTH_JWT_SECRET", env) ||
    getEnvVar("ONCE_TOKEN_ENCRYPTION_KEY", env) ||
    getEnvVar("DATABASE_URL", env) ||
    getEnvVar("NEON_DATABASE_URL", env);
  if (configured) {
    return new Uint8Array(
      crypto.createHash("sha256").update(`zedbute-jwt:${configured}`, "utf8").digest()
    );
  }
  return EPHEMERAL_JWT_SECRET;
}

function hashPassword(password: string): string {
  const saltHex = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password.normalize("NFKC"), saltHex, 64, {
    N: 16384,
    r: 8,
    p: 1,
  });
  return `${saltHex}:${derived.toString("hex")}`;
}

export function verifyPasswordHash(password: string, storedHash: string): boolean {
  if (!password || !storedHash) return false;
  const trimmedHash = storedHash.trim();
  const parts = trimmedHash.split(":");
  if (parts.length !== 2) return false;
  const [saltHex, expectedHex] = parts;
  if (!saltHex || !expectedHex || expectedHex.length % 2 !== 0) return false;

  let expected: Buffer;
  try {
    expected = Buffer.from(expectedHex, "hex");
  } catch {
    return false;
  }
  if (expected.length === 0) return false;

  const normalizedPw = password.normalize("NFKC");
  const passwordCandidates = normalizedPw === password ? [normalizedPw] : [normalizedPw, password];
  const saltCandidates: Array<string | Buffer> = [saltHex];
  if (/^[0-9a-f]+$/i.test(saltHex) && saltHex.length % 2 === 0) {
    saltCandidates.push(Buffer.from(saltHex, "hex"));
  }

  // Try both localAuth scrypt (r=8) and Better Auth / Neon Auth scrypt (r=16)
  const scryptParams = [
    { N: 16384, r: 16, p: 1, maxmem: 128 * 16384 * 16 * 2 },
    { N: 16384, r: 8, p: 1, maxmem: 128 * 16384 * 8 * 2 },
  ];

  for (const params of scryptParams) {
    for (const pw of passwordCandidates) {
      for (const salt of saltCandidates) {
        try {
          const derived = crypto.scryptSync(pw, salt, expected.length, params);
          if (derived.length === expected.length && crypto.timingSafeEqual(derived, expected)) {
            return true;
          }
        } catch {
          // Try next scrypt parameter combination
        }
      }
    }
  }

  return false;
}

function timingSafeEqualString(a: string, b: string): boolean {
  const aDigest = crypto.createHash("sha256").update(a, "utf8").digest();
  const bDigest = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(aDigest, bDigest);
}

function getNodeFsModules(): { fs: any; path: any } | null {
  if (!isNodeRuntime()) return null;
  try {
    const getBuiltin = (process as any).getBuiltinModule as ((name: string) => any) | undefined;
    if (!getBuiltin) return null;
    const fsMod = getBuiltin("node:fs");
    const pathMod = getBuiltin("node:path");
    if (fsMod && pathMod && typeof fsMod.existsSync === "function") {
      return { fs: fsMod, path: pathMod };
    }
  } catch {
    // Non-Node runtimes fall back to in-memory map
  }
  return null;
}

const inMemoryUsers = new Map<string, LocalAuthUserRecord>();

function loadUsersStore(): Map<string, LocalAuthUserRecord> {
  const nodeMods = getNodeFsModules();
  if (!nodeMods) return inMemoryUsers;

  const map = new Map<string, LocalAuthUserRecord>(inMemoryUsers);
  try {
    const { fs, path } = nodeMods;
    const dataDir = path.resolve(process.cwd(), ".data");
    const usersFile = path.join(dataDir, "auth_users.json");
    if (!fs.existsSync(usersFile)) {
      return map;
    }
    const raw = fs.readFileSync(usersFile, "utf8");
    const parsed = JSON.parse(raw) as { users?: Record<string, LocalAuthUserRecord> };
    if (parsed?.users && typeof parsed.users === "object") {
      for (const [email, rec] of Object.entries(parsed.users)) {
        if (rec && rec.id && rec.email && rec.passwordHash) {
          map.set(email.toLowerCase(), rec);
          inMemoryUsers.set(email.toLowerCase(), rec);
        }
      }
    }
    return map;
  } catch {
    return map;
  }
}

function saveUsersStore(users: Map<string, LocalAuthUserRecord>): void {
  inMemoryUsers.clear();
  for (const [k, v] of users.entries()) {
    inMemoryUsers.set(k, v);
  }
  const nodeMods = getNodeFsModules();
  if (!nodeMods) return;

  try {
    const { fs, path } = nodeMods;
    const dataDir = path.resolve(process.cwd(), ".data");
    const usersFile = path.join(dataDir, "auth_users.json");
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const serialized: Record<string, LocalAuthUserRecord> = {};
    for (const [k, v] of users.entries()) {
      serialized[k] = v;
    }
    fs.writeFileSync(usersFile, JSON.stringify({ users: serialized }, null, 2), "utf8");
  } catch {
    // Ignore read-only filesystem errors
  }
}

function toSessionUser(record: Pick<LocalAuthUserRecord, "id" | "email" | "fullName" | "role" | "createdAt">): LocalAuthSessionUser {
  return {
    id: record.id,
    email: record.email,
    user_metadata: {
      full_name: record.fullName,
      displayName: record.fullName,
      name: record.fullName,
    },
    app_metadata: {
      provider: "email",
      role: record.role,
    },
    created_at: record.createdAt,
  };
}

function deterministicAdminUuid(email: string): string {
  const hash = crypto.createHash("sha256").update(`zedbute-admin:${email}`, "utf8").digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export async function signLocalAuthToken(
  user: Pick<LocalAuthUserRecord, "id" | "email" | "fullName" | "role">,
  env?: RuntimeEnv
): Promise<string> {
  return new SignJWT({
    email: user.email,
    name: user.fullName,
    role: user.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuer("zedbute-local-auth")
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getJwtSecretBytes(env));
}

export async function verifyLocalAuthToken(
  token: string,
  env?: RuntimeEnv
): Promise<{ id: string; email: string; fullName: string; isAdmin: boolean } | null> {
  if (!token || token.split(".").length !== 3) return null;
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes(env), {
      issuer: "zedbute-local-auth",
    });
    const id = typeof payload.sub === "string" ? payload.sub.trim() : "";
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    const fullName = typeof payload.name === "string" ? payload.name.trim() : email.split("@")[0] || "Artist";
    const isAdmin = payload.role === "admin";
    if (!id || !email) return null;
    return { id, email, fullName, isAdmin };
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function extractRequestAuthToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(typeof req.headers.cookie === "string" ? req.headers.cookie : undefined);
  return cookies[SESSION_COOKIE_NAME] || null;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  return proto === "https";
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${SESSION_TTL_SECONDS}`,
    "HttpOnly",
  ];
  if (https) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.append("Set-Cookie", parts.join("; "));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
  ];
  if (https) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.append("Set-Cookie", parts.join("; "));
}

const authRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkAuthRateLimit(ip: string): boolean {
  const now = Date.now();
  if (authRateBuckets.size > 1000) {
    for (const [k, v] of authRateBuckets.entries()) {
      if (v.resetAt <= now) authRateBuckets.delete(k);
    }
  }
  const existing = authRateBuckets.get(ip);
  if (!existing || existing.resetAt <= now) {
    authRateBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (existing.count >= MAX_AUTH_ATTEMPTS) return false;
  existing.count += 1;
  return true;
}

interface DbAuthLookupResult {
  id: string;
  email: string;
  fullName: string;
  createdAt?: string;
  hasNeonUser: boolean;
  passwordHashes: string[];
  isAdmin: boolean;
}

async function lookupDbAuthUserByEmail(
  email: string,
  env?: RuntimeEnv
): Promise<DbAuthLookupResult | null> {
  const sql = getNeonSql(env);
  if (!sql) return null;

  let userId = "";
  let fullName = "";
  let createdAt: string | undefined;
  let hasNeonUser = false;
  const passwordHashes: string[] = [];

  try {
    const neonUsers = await sql`
      SELECT id::text AS id, email, name, "createdAt" AS created_at
      FROM neon_auth."user"
      WHERE lower(email) = ${email}
      LIMIT 1
    `;
    if (neonUsers.length > 0 && neonUsers[0]?.id) {
      hasNeonUser = true;
      userId = String(neonUsers[0].id);
      if (typeof neonUsers[0].name === "string" && neonUsers[0].name.trim()) {
        fullName = neonUsers[0].name.trim();
      }
      if (neonUsers[0].created_at) {
        createdAt = new Date(neonUsers[0].created_at as string | Date).toISOString();
      }
    }
  } catch {
    // neon_auth schema may not exist in all environments
  }

  if (userId) {
    try {
      const accountRows = await sql`
        SELECT password, "providerId" AS provider_id
        FROM neon_auth."account"
        WHERE "userId"::text = ${userId}
          AND password IS NOT NULL
          AND password <> ''
      `;
      for (const row of accountRows) {
        if (typeof row.password === "string" && row.password.trim()) {
          passwordHashes.push(row.password.trim());
        }
      }
    } catch {
      // Ignore account lookup failures
    }
  }

  try {
    const profileRows = await sql`
      SELECT id::text AS id, full_name, artist_name, created_at
      FROM public.profiles
      WHERE (${isValidUuid(userId)} AND id = ${isValidUuid(userId) ? userId : "00000000-0000-0000-0000-000000000000"}::uuid)
         OR lower(email) = ${email}
      LIMIT 1
    `;
    if (profileRows.length > 0) {
      const p = profileRows[0];
      if (!userId && p.id) {
        userId = String(p.id);
      }
      if (!fullName) {
        const candidate =
          (typeof p.artist_name === "string" && p.artist_name.trim()) ||
          (typeof p.full_name === "string" && p.full_name.trim()) ||
          "";
        if (candidate) fullName = candidate;
      }
      if (!createdAt && p.created_at) {
        createdAt = new Date(p.created_at as string | Date).toISOString();
      }
    }
  } catch {
    // Ignore if profiles table unavailable
  }

  const isAdmin = await isUserAdminInDb(userId, env, email);

  if (!userId && !isAdmin) {
    return null;
  }

  return {
    id: userId,
    email,
    fullName: fullName || email.split("@")[0] || "Artist",
    createdAt,
    hasNeonUser,
    passwordHashes,
    isAdmin,
  };
}

export async function handleLocalSignup(
  params: { clientIp: string; body: unknown },
  env?: RuntimeEnv
): Promise<{ status: number; body: Record<string, unknown>; token?: string }> {
  if (!checkAuthRateLimit(params.clientIp || "unknown")) {
    return { status: 429, body: { error: "Too many signup attempts. Please try again later." } };
  }

  const body =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : {};

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const rawName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const fullName = (rawName || email.split("@")[0] || "Artist").slice(0, 100);

  if (!email || email.length > 255 || !EMAIL_REGEX.test(email)) {
    return { status: 400, body: { error: "Please enter a valid email address." } };
  }
  if (password.length < 6 || password.length > 200) {
    return { status: 400, body: { error: "Password must be between 6 and 200 characters." } };
  }

  const configuredAdminEmail = getEnvVar("ADMIN_EMAIL", env).trim().toLowerCase();
  if (configuredAdminEmail && email === configuredAdminEmail) {
    return { status: 409, body: { error: "This email is already registered. Please login instead." } };
  }

  const users = loadUsersStore();
  if (users.has(email)) {
    return { status: 409, body: { error: "This email is already registered. Please login instead." } };
  }

  const existingDbUser = await lookupDbAuthUserByEmail(email, env);
  if (existingDbUser?.hasNeonUser) {
    return { status: 409, body: { error: "This email is already registered. Please login instead." } };
  }

  const now = new Date().toISOString();
  const record: LocalAuthUserRecord = {
    id: crypto.randomUUID(),
    email,
    fullName,
    passwordHash: hashPassword(password),
    role: "user",
    createdAt: now,
    updatedAt: now,
  };

  users.set(email, record);
  saveUsersStore(users);

  const token = await signLocalAuthToken(record, env);
  const sessionUser = toSessionUser(record);
  const session: LocalAuthSession = {
    access_token: token,
    token_type: "bearer",
    expires_in: SESSION_TTL_SECONDS,
    user: sessionUser,
  };

  return {
    status: 201,
    token,
    body: {
      user: sessionUser,
      session,
    },
  };
}

export async function handleLocalLogin(
  params: { clientIp: string; body: unknown },
  env?: RuntimeEnv
): Promise<{ status: number; body: Record<string, unknown>; token?: string }> {
  if (!checkAuthRateLimit(params.clientIp || "unknown")) {
    return { status: 429, body: { error: "Too many login attempts. Please try again later." } };
  }

  const body =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : {};

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!email || email.length > 255 || !EMAIL_REGEX.test(email) || !password || password.length > 200) {
    return { status: 400, body: { error: "Invalid email or password format." } };
  }

  const adminEmail = getEnvVar("ADMIN_EMAIL", env).trim().toLowerCase();
  const adminPassword = getEnvVar("ADMIN_PASSWORD", env);

  if (adminEmail && adminPassword && timingSafeEqualString(email, adminEmail)) {
    if (!timingSafeEqualString(password, adminPassword)) {
      return { status: 401, body: { error: "Invalid email or password." } };
    }
    const dbAdminUser = await lookupDbAuthUserByEmail(adminEmail, env);
    const adminRecord: LocalAuthUserRecord = {
      id: dbAdminUser?.id && isValidUuid(dbAdminUser.id) ? dbAdminUser.id : deterministicAdminUuid(adminEmail),
      email: adminEmail,
      fullName: dbAdminUser?.fullName || "ZedBute Admin",
      passwordHash: "",
      role: "admin",
      createdAt: dbAdminUser?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const token = await signLocalAuthToken(adminRecord, env);
    const sessionUser = toSessionUser(adminRecord);
    return {
      status: 200,
      token,
      body: {
        user: sessionUser,
        session: {
          access_token: token,
          token_type: "bearer",
          expires_in: SESSION_TTL_SECONDS,
          user: sessionUser,
        },
      },
    };
  }

  const users = loadUsersStore();
  const record = users.get(email);
  const dbUser = await lookupDbAuthUserByEmail(email, env);

  const localPasswordMatched = Boolean(record && verifyPasswordHash(password, record.passwordHash));
  const dbPasswordMatched = Boolean(
    dbUser && dbUser.passwordHashes.some((hash) => verifyPasswordHash(password, hash))
  );

  if (!localPasswordMatched && !dbPasswordMatched) {
    return { status: 401, body: { error: "Invalid email or password." } };
  }

  const resolvedId =
    dbUser?.id && isValidUuid(dbUser.id)
      ? dbUser.id
      : record?.id || deterministicAdminUuid(email);
  const isAdmin =
    Boolean(dbUser?.isAdmin) ||
    record?.role === "admin" ||
    (Boolean(adminEmail) && email === adminEmail) ||
    (await isUserAdminInDb(resolvedId, env, email));

  const resolvedUser: LocalAuthUserRecord = {
    id: resolvedId,
    email,
    fullName: dbUser?.fullName || record?.fullName || email.split("@")[0] || "Artist",
    passwordHash: "",
    role: isAdmin ? "admin" : "user",
    createdAt: dbUser?.createdAt || record?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const token = await signLocalAuthToken(resolvedUser, env);
  const sessionUser = toSessionUser(resolvedUser);
  return {
    status: 200,
    token,
    body: {
      user: sessionUser,
      session: {
        access_token: token,
        token_type: "bearer",
        expires_in: SESSION_TTL_SECONDS,
        user: sessionUser,
      },
    },
  };
}

export async function handleLocalSession(
  token: string | null,
  env?: RuntimeEnv
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!token) {
    return { status: 200, body: { session: null, user: null } };
  }

  const verified = await verifyLocalAuthToken(token, env);
  if (!verified) {
    return { status: 200, body: { session: null, user: null } };
  }

  const users = loadUsersStore();
  const stored = users.get(verified.email);
  const configuredAdminEmail = getEnvVar("ADMIN_EMAIL", env).trim().toLowerCase();
  const dbAdmin =
    verified.isAdmin ||
    stored?.role === "admin" ||
    (Boolean(configuredAdminEmail) && verified.email === configuredAdminEmail) ||
    (await isUserAdminInDb(verified.id, env, verified.email));

  const sessionUser = toSessionUser({
    id: verified.id,
    email: verified.email,
    fullName: stored?.fullName || verified.fullName,
    role: dbAdmin ? "admin" : "user",
    createdAt: stored?.createdAt || new Date().toISOString(),
  });

  return {
    status: 200,
    body: {
      user: sessionUser,
      session: {
        access_token: token,
        token_type: "bearer",
        expires_in: SESSION_TTL_SECONDS,
        user: sessionUser,
      },
    },
  };
}

export async function handleLocalUpdateUser(
  params: { token: string | null; body: unknown },
  env?: RuntimeEnv
): Promise<{ status: number; body: Record<string, unknown>; token?: string }> {
  if (!params.token) {
    return { status: 401, body: { error: "Authentication required" } };
  }
  const verified = await verifyLocalAuthToken(params.token, env);
  if (!verified) {
    return { status: 401, body: { error: "Invalid or expired user session" } };
  }

  const body =
    params.body && typeof params.body === "object" && !Array.isArray(params.body)
      ? (params.body as Record<string, unknown>)
      : {};

  const users = loadUsersStore();
  const existing = users.get(verified.email);
  if (!existing) {
    return { status: 404, body: { error: "User account not found" } };
  }

  const dataObj =
    body.data && typeof body.data === "object" && !Array.isArray(body.data)
      ? (body.data as Record<string, unknown>)
      : null;

  const nextName =
    typeof dataObj?.full_name === "string" && dataObj.full_name.trim()
      ? dataObj.full_name.trim().slice(0, 100)
      : typeof dataObj?.name === "string" && dataObj.name.trim()
        ? dataObj.name.trim().slice(0, 100)
        : existing.fullName;

  let nextPasswordHash = existing.passwordHash;
  if (typeof body.password === "string" && body.password.length > 0) {
    if (body.password.length < 6 || body.password.length > 200) {
      return { status: 400, body: { error: "Password must be between 6 and 200 characters." } };
    }
    if (typeof body.currentPassword === "string" && body.currentPassword.length > 0) {
      if (!verifyPasswordHash(body.currentPassword, existing.passwordHash)) {
        return { status: 401, body: { error: "Current password is incorrect." } };
      }
    }
    nextPasswordHash = hashPassword(body.password);
  }

  const updated: LocalAuthUserRecord = {
    ...existing,
    fullName: nextName,
    passwordHash: nextPasswordHash,
    updatedAt: new Date().toISOString(),
  };

  users.set(verified.email, updated);
  saveUsersStore(users);

  const newToken = await signLocalAuthToken(updated, env);
  const sessionUser = toSessionUser(updated);
  return {
    status: 200,
    token: newToken,
    body: {
      user: sessionUser,
      session: {
        access_token: newToken,
        token_type: "bearer",
        expires_in: SESSION_TTL_SECONDS,
        user: sessionUser,
      },
    },
  };
}
