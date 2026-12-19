var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// server/runtimeEnv.ts
function setActiveRuntimeEnv(env) {
  activeRuntimeEnv = env ? { ...env } : {};
}
function getRuntimeEnv(override) {
  const procEnv = typeof process !== "undefined" && process.env ? process.env : {};
  return {
    ...procEnv,
    ...activeRuntimeEnv,
    ...override || {}
  };
}
function getEnvVar(key, override) {
  const env = getRuntimeEnv(override);
  const raw = env[key];
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/^["']+|["']+$/g, "").trim();
}
function isNodeRuntime() {
  return typeof process !== "undefined" && Boolean(process.versions?.node);
}
function getAllowedOrigins(requestOrigin, override) {
  const configured = getEnvVar("APP_URL", override) || getEnvVar("ALLOWED_ORIGIN", override);
  const defaults = [
    "https://www.zedbute.com",
    "https://zedbute.com",
    "http://localhost:3000",
    "http://127.0.0.1:3000"
  ];
  const origins = new Set(defaults);
  if (configured) {
    for (const part of configured.split(",")) {
      const cleaned = part.trim().replace(/\/+$/, "");
      if (cleaned) origins.add(cleaned);
    }
  }
  if (requestOrigin && /^https:\/\/[a-z0-9.-]+\.(?:pages\.dev|vercel\.app|run\.app|aistudio\.google\.com)$/i.test(requestOrigin)) {
    origins.add(requestOrigin);
  }
  return Array.from(origins);
}
var activeRuntimeEnv;
var init_runtimeEnv = __esm({
  "server/runtimeEnv.ts"() {
    activeRuntimeEnv = {};
  }
});

// server/localAuth.ts
var localAuth_exports = {};
__export(localAuth_exports, {
  clearSessionCookie: () => clearSessionCookie,
  extractRequestAuthToken: () => extractRequestAuthToken,
  handleLocalLogin: () => handleLocalLogin,
  handleLocalSession: () => handleLocalSession,
  handleLocalSignup: () => handleLocalSignup,
  handleLocalUpdateUser: () => handleLocalUpdateUser,
  parseCookies: () => parseCookies,
  setSessionCookie: () => setSessionCookie,
  signLocalAuthToken: () => signLocalAuthToken,
  verifyLocalAuthToken: () => verifyLocalAuthToken,
  verifyPasswordHash: () => verifyPasswordHash
});
import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
function getJwtSecretBytes(env) {
  const configured = getEnvVar("AUTH_JWT_SECRET", env) || getEnvVar("ONCE_TOKEN_ENCRYPTION_KEY", env) || getEnvVar("DATABASE_URL", env) || getEnvVar("NEON_DATABASE_URL", env);
  if (configured) {
    return new Uint8Array(
      crypto.createHash("sha256").update(`zedbute-jwt:${configured}`, "utf8").digest()
    );
  }
  return EPHEMERAL_JWT_SECRET;
}
function hashPassword(password) {
  const saltHex = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password.normalize("NFKC"), saltHex, 64, {
    N: 16384,
    r: 8,
    p: 1
  });
  return `${saltHex}:${derived.toString("hex")}`;
}
function verifyPasswordHash(password, storedHash) {
  if (!password || !storedHash) return false;
  const trimmedHash = storedHash.trim();
  const parts = trimmedHash.split(":");
  if (parts.length !== 2) return false;
  const [saltHex, expectedHex] = parts;
  if (!saltHex || !expectedHex || expectedHex.length % 2 !== 0) return false;
  let expected;
  try {
    expected = Buffer.from(expectedHex, "hex");
  } catch {
    return false;
  }
  if (expected.length === 0) return false;
  const normalizedPw = password.normalize("NFKC");
  const passwordCandidates = normalizedPw === password ? [normalizedPw] : [normalizedPw, password];
  const saltCandidates = [saltHex];
  if (/^[0-9a-f]+$/i.test(saltHex) && saltHex.length % 2 === 0) {
    saltCandidates.push(Buffer.from(saltHex, "hex"));
  }
  const scryptParams = [
    { N: 16384, r: 16, p: 1, maxmem: 128 * 16384 * 16 * 2 },
    { N: 16384, r: 8, p: 1, maxmem: 128 * 16384 * 8 * 2 }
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
        }
      }
    }
  }
  return false;
}
function timingSafeEqualString(a, b) {
  const aDigest = crypto.createHash("sha256").update(a, "utf8").digest();
  const bDigest = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(aDigest, bDigest);
}
function getNodeFsModules() {
  if (!isNodeRuntime()) return null;
  try {
    const getBuiltin = process.getBuiltinModule;
    if (!getBuiltin) return null;
    const fsMod = getBuiltin("node:fs");
    const pathMod = getBuiltin("node:path");
    if (fsMod && pathMod && typeof fsMod.existsSync === "function") {
      return { fs: fsMod, path: pathMod };
    }
  } catch {
  }
  return null;
}
function loadUsersStore() {
  const nodeMods = getNodeFsModules();
  if (!nodeMods) return inMemoryUsers;
  const map = new Map(inMemoryUsers);
  try {
    const { fs, path } = nodeMods;
    const dataDir = path.resolve(process.cwd(), ".data");
    const usersFile = path.join(dataDir, "auth_users.json");
    if (!fs.existsSync(usersFile)) {
      return map;
    }
    const raw = fs.readFileSync(usersFile, "utf8");
    const parsed = JSON.parse(raw);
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
function saveUsersStore(users) {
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
    const serialized = {};
    for (const [k, v] of users.entries()) {
      serialized[k] = v;
    }
    fs.writeFileSync(usersFile, JSON.stringify({ users: serialized }, null, 2), "utf8");
  } catch {
  }
}
function toSessionUser(record) {
  return {
    id: record.id,
    email: record.email,
    user_metadata: {
      full_name: record.fullName,
      displayName: record.fullName,
      name: record.fullName
    },
    app_metadata: {
      provider: "email",
      role: record.role
    },
    created_at: record.createdAt
  };
}
function deterministicAdminUuid(email) {
  const hash = crypto.createHash("sha256").update(`zedbute-admin:${email}`, "utf8").digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = bytes[6] & 15 | 64;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
async function signLocalAuthToken(user, env) {
  return new SignJWT({
    email: user.email,
    name: user.fullName,
    role: user.role
  }).setProtectedHeader({ alg: "HS256" }).setSubject(user.id).setIssuer("zedbute-local-auth").setIssuedAt().setExpirationTime(`${SESSION_TTL_SECONDS}s`).sign(getJwtSecretBytes(env));
}
async function verifyLocalAuthToken(token, env) {
  if (!token || token.split(".").length !== 3) return null;
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes(env), {
      issuer: "zedbute-local-auth"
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
function parseCookies(cookieHeader) {
  const result = {};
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
function extractRequestAuthToken(req) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(typeof req.headers.cookie === "string" ? req.headers.cookie : void 0);
  return cookies[SESSION_COOKIE_NAME] || null;
}
function isHttpsRequest(req) {
  if (req.secure) return true;
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  return proto === "https";
}
function setSessionCookie(req, res, token) {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${SESSION_TTL_SECONDS}`,
    "HttpOnly"
  ];
  if (https) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.append("Set-Cookie", parts.join("; "));
}
function clearSessionCookie(req, res) {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly"
  ];
  if (https) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.append("Set-Cookie", parts.join("; "));
}
function checkAuthRateLimit(ip) {
  const now = Date.now();
  if (authRateBuckets.size > 1e3) {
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
async function lookupDbAuthUserByEmail(email, env) {
  const sql = getNeonSql(env);
  if (!sql) return null;
  let userId = "";
  let fullName = "";
  let createdAt;
  let hasNeonUser = false;
  const passwordHashes = [];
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
        createdAt = new Date(neonUsers[0].created_at).toISOString();
      }
    }
  } catch {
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
        const candidate = typeof p.artist_name === "string" && p.artist_name.trim() || typeof p.full_name === "string" && p.full_name.trim() || "";
        if (candidate) fullName = candidate;
      }
      if (!createdAt && p.created_at) {
        createdAt = new Date(p.created_at).toISOString();
      }
    }
  } catch {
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
    isAdmin
  };
}
async function handleLocalSignup(params, env) {
  if (!checkAuthRateLimit(params.clientIp || "unknown")) {
    return { status: 429, body: { error: "Too many signup attempts. Please try again later." } };
  }
  const body = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : {};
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
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const record = {
    id: crypto.randomUUID(),
    email,
    fullName,
    passwordHash: hashPassword(password),
    role: "user",
    createdAt: now,
    updatedAt: now
  };
  users.set(email, record);
  saveUsersStore(users);
  const token = await signLocalAuthToken(record, env);
  const sessionUser = toSessionUser(record);
  const session = {
    access_token: token,
    token_type: "bearer",
    expires_in: SESSION_TTL_SECONDS,
    user: sessionUser
  };
  return {
    status: 201,
    token,
    body: {
      user: sessionUser,
      session
    }
  };
}
async function handleLocalLogin(params, env) {
  if (!checkAuthRateLimit(params.clientIp || "unknown")) {
    return { status: 429, body: { error: "Too many login attempts. Please try again later." } };
  }
  const body = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : {};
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
    const adminRecord = {
      id: dbAdminUser?.id && isValidUuid(dbAdminUser.id) ? dbAdminUser.id : deterministicAdminUuid(adminEmail),
      email: adminEmail,
      fullName: dbAdminUser?.fullName || "ZedBute Admin",
      passwordHash: "",
      role: "admin",
      createdAt: dbAdminUser?.createdAt || (/* @__PURE__ */ new Date()).toISOString(),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    const token2 = await signLocalAuthToken(adminRecord, env);
    const sessionUser2 = toSessionUser(adminRecord);
    return {
      status: 200,
      token: token2,
      body: {
        user: sessionUser2,
        session: {
          access_token: token2,
          token_type: "bearer",
          expires_in: SESSION_TTL_SECONDS,
          user: sessionUser2
        }
      }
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
  const resolvedId = dbUser?.id && isValidUuid(dbUser.id) ? dbUser.id : record?.id || deterministicAdminUuid(email);
  const isAdmin = Boolean(dbUser?.isAdmin) || record?.role === "admin" || Boolean(adminEmail) && email === adminEmail || await isUserAdminInDb(resolvedId, env, email);
  const resolvedUser = {
    id: resolvedId,
    email,
    fullName: dbUser?.fullName || record?.fullName || email.split("@")[0] || "Artist",
    passwordHash: "",
    role: isAdmin ? "admin" : "user",
    createdAt: dbUser?.createdAt || record?.createdAt || (/* @__PURE__ */ new Date()).toISOString(),
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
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
        user: sessionUser
      }
    }
  };
}
async function handleLocalSession(token, env) {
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
  const dbAdmin = verified.isAdmin || stored?.role === "admin" || Boolean(configuredAdminEmail) && verified.email === configuredAdminEmail || await isUserAdminInDb(verified.id, env, verified.email);
  const sessionUser = toSessionUser({
    id: verified.id,
    email: verified.email,
    fullName: stored?.fullName || verified.fullName,
    role: dbAdmin ? "admin" : "user",
    createdAt: stored?.createdAt || (/* @__PURE__ */ new Date()).toISOString()
  });
  return {
    status: 200,
    body: {
      user: sessionUser,
      session: {
        access_token: token,
        token_type: "bearer",
        expires_in: SESSION_TTL_SECONDS,
        user: sessionUser
      }
    }
  };
}
async function handleLocalUpdateUser(params, env) {
  if (!params.token) {
    return { status: 401, body: { error: "Authentication required" } };
  }
  const verified = await verifyLocalAuthToken(params.token, env);
  if (!verified) {
    return { status: 401, body: { error: "Invalid or expired user session" } };
  }
  const body = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : {};
  const users = loadUsersStore();
  const existing = users.get(verified.email);
  if (!existing) {
    return { status: 404, body: { error: "User account not found" } };
  }
  const dataObj = body.data && typeof body.data === "object" && !Array.isArray(body.data) ? body.data : null;
  const nextName = typeof dataObj?.full_name === "string" && dataObj.full_name.trim() ? dataObj.full_name.trim().slice(0, 100) : typeof dataObj?.name === "string" && dataObj.name.trim() ? dataObj.name.trim().slice(0, 100) : existing.fullName;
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
  const updated = {
    ...existing,
    fullName: nextName,
    passwordHash: nextPasswordHash,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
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
        user: sessionUser
      }
    }
  };
}
var EMAIL_REGEX, SESSION_COOKIE_NAME, SESSION_TTL_SECONDS, MAX_AUTH_ATTEMPTS, RATE_WINDOW_MS, EPHEMERAL_JWT_SECRET, inMemoryUsers, authRateBuckets;
var init_localAuth = __esm({
  "server/localAuth.ts"() {
    init_neon();
    init_runtimeEnv();
    EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    SESSION_COOKIE_NAME = "zedbute_session";
    SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
    MAX_AUTH_ATTEMPTS = 30;
    RATE_WINDOW_MS = 15 * 60 * 1e3;
    EPHEMERAL_JWT_SECRET = new Uint8Array(crypto.randomBytes(32));
    inMemoryUsers = /* @__PURE__ */ new Map();
    authRateBuckets = /* @__PURE__ */ new Map();
  }
});

// server/neon.ts
import { neon } from "@neondatabase/serverless";
import { createRemoteJWKSet, jwtVerify as jwtVerify2 } from "jose";
function isValidUuid(value) {
  return Boolean(value && UUID_REGEX.test(value.trim()));
}
function deriveNeonEndpoints(inputUrl) {
  const safeInput = inputUrl.trim();
  if (!safeInput) return null;
  try {
    const parsed = new URL(safeInput);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const hostLabels = parsed.hostname.split(".");
    if (hostLabels.length < 3) return null;
    let baseLabels = hostLabels;
    let cleanPath = parsed.pathname.replace(/\/\.well-known\/.*$/i, "").replace(/\/jwks\.json$/i, "").replace(/\/+$/, "");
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
      dataApi: `${parsed.protocol}//${dataApiHost}${port}${cleanPath}/rest/v1`
    };
  } catch {
    return null;
  }
}
function resolveNeonUrl(env) {
  return getEnvVar("NEON_URL", env) || getEnvVar("VITE_NEON_URL", env);
}
function resolveDatabaseUrl(env) {
  return getEnvVar("DATABASE_URL", env) || getEnvVar("NEON_DATABASE_URL", env);
}
function getNeonSql(env) {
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
function getJwksClient(jwksUrl) {
  let cached = jwksCache.get(jwksUrl);
  if (!cached) {
    cached = createRemoteJWKSet(new URL(jwksUrl));
    jwksCache.set(jwksUrl, cached);
  }
  return cached;
}
async function verifyJwtViaJwks(token, authBaseUrl) {
  if (token.split(".").length !== 3) return null;
  const candidates = [
    `${authBaseUrl}/.well-known/jwks.json`,
    `${authBaseUrl}/jwks.json`
  ];
  for (const jwksUrl of candidates) {
    try {
      const jwks = getJwksClient(jwksUrl);
      const { payload } = await jwtVerify2(token, jwks);
      const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
      if (sub) {
        return {
          id: sub,
          email: typeof payload.email === "string" ? payload.email : void 0
        };
      }
    } catch {
    }
  }
  return null;
}
async function verifyTokenViaSessionEndpoint(token, authBaseUrl) {
  try {
    const res = await fetch(`${authBaseUrl}/get-session`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json"
      }
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const id = data?.user?.id?.trim();
    if (!id) return null;
    return {
      id,
      email: typeof data?.user?.email === "string" ? data.user.email : void 0
    };
  } catch {
    return null;
  }
}
async function isUserAdminInDb(userId, env, email) {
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
    }
  }
  return false;
}
async function authenticateBearerToken(authHeader, env) {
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
    const { verifyLocalAuthToken: verifyLocalAuthToken2 } = await Promise.resolve().then(() => (init_localAuth(), localAuth_exports));
    const localVerified = await verifyLocalAuthToken2(token, env);
    if (!localVerified) {
      return { ok: false, status: 401, error: "Invalid or expired user session" };
    }
    const configuredAdminEmail = getEnvVar("ADMIN_EMAIL", env).trim().toLowerCase();
    const isAdmin2 = localVerified.isAdmin || Boolean(configuredAdminEmail) && localVerified.email === configuredAdminEmail || await isUserAdminInDb(localVerified.id, env, localVerified.email);
    return {
      ok: true,
      user: {
        id: localVerified.id,
        email: localVerified.email,
        jwt: token,
        isAdmin: isAdmin2
      }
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
      isAdmin
    }
  };
}
var UUID_REGEX, sqlClientCache, jwksCache;
var init_neon = __esm({
  "server/neon.ts"() {
    init_runtimeEnv();
    UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    sqlClientCache = /* @__PURE__ */ new Map();
    jwksCache = /* @__PURE__ */ new Map();
  }
});

// server/adminAuth.ts
var adminAuth_exports = {};
__export(adminAuth_exports, {
  adminAuthRouter: () => adminAuthRouter,
  createAdminAuthRouter: () => createAdminAuthRouter,
  handleAdminLogin: () => handleAdminLogin,
  handleAdminStatus: () => handleAdminStatus,
  provisionNeonAdminAccount: () => provisionNeonAdminAccount,
  timingSafeMatch: () => timingSafeMatch
});
import crypto2 from "node:crypto";
import express from "express";
function hashBetterAuthScrypt(password) {
  const saltHex = crypto2.randomBytes(16).toString("hex");
  const key = crypto2.scryptSync(password.normalize("NFKC"), saltHex, 64, {
    N: 16384,
    r: 16,
    p: 1,
    maxmem: 128 * 16384 * 16 * 2
  });
  return `${saltHex}:${key.toString("hex")}`;
}
function resolveAuthRequestOrigin(origin, env) {
  if (origin) {
    try {
      return new URL(origin).origin;
    } catch {
    }
  }
  const appUrl = getEnvVar("APP_URL", env).split(",")[0]?.trim();
  if (appUrl) {
    try {
      return new URL(appUrl).origin;
    } catch {
    }
  }
  return "https://www.zedbute.com";
}
async function provisionNeonAdminAccount(email, password, env, origin) {
  const sql = getNeonSql(env);
  const endpoints = deriveNeonEndpoints(resolveNeonUrl(env));
  if (!sql || !endpoints) {
    throw new Error("Server requires NEON_URL and DATABASE_URL to provision the admin account.");
  }
  const normalizedEmail = email.trim().toLowerCase();
  const effectiveOrigin = resolveAuthRequestOrigin(origin, env);
  const authHeaders = {
    "Content-Type": "application/json",
    Origin: effectiveOrigin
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
        name: "ZedBute Admin"
      })
    });
    if (signUpRes.ok) {
      const signUpData = await signUpRes.json().catch(() => null);
      if (signUpData?.user?.id) {
        userId = String(signUpData.user.id);
      }
    } else {
      const errBody = await signUpRes.json().catch(() => null);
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
      } catch (sqlFallbackErr) {
        const extra = signUpErrorMsg ? ` (Neon Auth: ${signUpErrorMsg})` : "";
        throw new Error(
          `Failed creating admin account in Neon Auth${extra}: ${sqlFallbackErr?.message || sqlFallbackErr}`
        );
      }
    }
  } else {
    const signInTest = await fetch(`${endpoints.auth}/sign-in/email`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ email: normalizedEmail, password })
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
        body: JSON.stringify({ email: normalizedEmail, password })
      });
      if (!verifyRetry.ok) {
        const retryErr = await verifyRetry.json().catch(() => null);
        const msg = retryErr?.message || retryErr?.error || `HTTP ${verifyRetry.status}`;
        throw new Error(`Neon Auth rejected admin sign-in (${msg})`);
      }
    }
  }
  if (!userId || !isValidUuid(userId)) {
    throw new Error(
      signUpErrorMsg ? `Failed locating or provisioning Neon Auth admin user ID (${signUpErrorMsg})` : "Failed locating or provisioning Neon Auth admin user ID"
    );
  }
  await sql`
    UPDATE neon_auth."user"
    SET "emailVerified" = TRUE, "updatedAt" = now()
    WHERE id::text = ${userId}
  `.catch(() => void 0);
  await sql`
    INSERT INTO public.profiles (id, email, full_name)
    VALUES (${userId}::uuid, ${normalizedEmail}, 'ZedBute Admin')
    ON CONFLICT (id) DO NOTHING
  `.catch(() => void 0);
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
  `.catch(() => void 0);
  return { id: userId, email: normalizedEmail };
}
function timingSafeMatch(candidate, expected) {
  const candidateDigest = crypto2.createHash("sha256").update(candidate, "utf8").digest();
  const expectedDigest = crypto2.createHash("sha256").update(expected, "utf8").digest();
  return crypto2.timingSafeEqual(candidateDigest, expectedDigest);
}
function checkRateLimit(buckets, ip) {
  const now = Date.now();
  if (buckets.size > 1e3) {
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }
  const existing = buckets.get(ip);
  if (!existing || existing.resetAt <= now) {
    buckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS2 });
    return true;
  }
  if (existing.count >= MAX_REQUESTS_PER_WINDOW) {
    return false;
  }
  existing.count += 1;
  return true;
}
async function handleAdminLogin(params, deps = defaultDeps, buckets = sharedRateBuckets) {
  if (!checkRateLimit(buckets, params.clientIp || "unknown")) {
    return {
      status: 429,
      body: { error: "Too many login attempts. Please try again later." }
    };
  }
  const bodyObj = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : {};
  const rawEmail = bodyObj.email;
  const rawPassword = bodyObj.password;
  if (typeof rawEmail !== "string" || typeof rawPassword !== "string" || rawEmail.length > 255 || rawPassword.length > 200) {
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
        error: "Server requires NEON_URL and DATABASE_URL to provision the admin account automatically."
      }
    };
  }
  try {
    if (params.origin) {
      await deps.ensureAdminAccount(configuredEmail, configuredPassword, params.origin);
    } else {
      await deps.ensureAdminAccount(configuredEmail, configuredPassword);
    }
    return { status: 200, body: { adminMatched: true, provisioned: true } };
  } catch (err) {
    console.error("[AdminAuth] Failed provisioning admin session:", err?.message || err);
    return {
      status: 500,
      body: {
        adminMatched: true,
        provisioned: false,
        error: err?.message || "Unable to prepare admin account right now. Please try again."
      }
    };
  }
}
async function handleAdminStatus(authorizationHeader, env) {
  const auth = await authenticateBearerToken(authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error, isAdmin: false } };
  }
  return {
    status: 200,
    body: {
      isAdmin: auth.user.isAdmin,
      userId: auth.user.id
    }
  };
}
function createAdminAuthRouter(deps = defaultDeps) {
  const router = express.Router();
  const rateBuckets = /* @__PURE__ */ new Map();
  router.post("/admin-login", async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    const origin = typeof req.headers.origin === "string" && req.headers.origin || typeof req.headers.referer === "string" && req.headers.referer || void 0;
    const result = await handleAdminLogin(
      { clientIp, origin, body: req.body },
      deps,
      rateBuckets
    );
    return res.status(result.status).json(result.body);
  });
  router.get("/admin-status", async (req, res) => {
    const token = extractRequestAuthToken(req);
    const authHeader = req.headers.authorization || (token ? `Bearer ${token}` : void 0);
    const result = await handleAdminStatus(authHeader);
    return res.status(result.status).json(result.body);
  });
  router.post("/signup", async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    const result = await handleLocalSignup({ clientIp, body: req.body });
    if (result.token) {
      setSessionCookie(req, res, result.token);
    }
    return res.status(result.status).json(result.body);
  });
  router.post("/login", async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    const result = await handleLocalLogin({ clientIp, body: req.body });
    if (result.token) {
      setSessionCookie(req, res, result.token);
    }
    return res.status(result.status).json(result.body);
  });
  router.get("/session", async (req, res) => {
    const token = extractRequestAuthToken(req);
    const result = await handleLocalSession(token);
    return res.status(result.status).json(result.body);
  });
  router.post("/logout", (req, res) => {
    const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
    if (origin && !getAllowedOrigins(origin).includes(origin)) {
      return res.status(403).json({ error: "Origin not allowed" });
    }
    clearSessionCookie(req, res);
    return res.status(200).json({ ok: true });
  });
  router.post("/update-user", async (req, res) => {
    const token = extractRequestAuthToken(req);
    const result = await handleLocalUpdateUser({ token, body: req.body });
    if (result.token) {
      setSessionCookie(req, res, result.token);
    }
    return res.status(result.status).json(result.body);
  });
  router.post("/reset-password", (_req, res) => {
    return res.status(503).json({
      error: "Password reset emails require Neon Auth (VITE_NEON_URL) or email delivery (RESEND_API_KEY) to be configured."
    });
  });
  return router;
}
var MAX_REQUESTS_PER_WINDOW, RATE_WINDOW_MS2, defaultDeps, sharedRateBuckets, adminAuthRouter;
var init_adminAuth = __esm({
  "server/adminAuth.ts"() {
    init_neon();
    init_runtimeEnv();
    init_localAuth();
    MAX_REQUESTS_PER_WINDOW = 30;
    RATE_WINDOW_MS2 = 15 * 60 * 1e3;
    defaultDeps = {
      getEnv: () => ({
        adminEmail: getEnvVar("ADMIN_EMAIL"),
        adminPassword: getEnvVar("ADMIN_PASSWORD")
      }),
      isConfigured: () => Boolean(getNeonSql() && deriveNeonEndpoints(resolveNeonUrl())),
      ensureAdminAccount: (email, password, origin) => provisionNeonAdminAccount(email, password, void 0, origin)
    };
    sharedRateBuckets = /* @__PURE__ */ new Map();
    adminAuthRouter = createAdminAuthRouter();
  }
});

// server/vercelHandler.ts
import { Buffer as Buffer4 } from "node:buffer";

// server/edgeApiHandler.ts
init_adminAuth();
import { Buffer as Buffer3 } from "node:buffer";

// server/appRoutes.ts
init_neon();
import { Router } from "express";

// server/once/notifications.ts
init_neon();
import crypto3 from "node:crypto";
var inMemoryNotifications = [];
async function sendNotification(params) {
  const notifType = params.type || "general";
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const id = crypto3.randomUUID();
  const record = {
    id,
    user_id: params.userId,
    title: params.title.trim(),
    message: params.message.trim(),
    type: notifType,
    is_read: false,
    created_at: now,
    metadata: params.metadata
  };
  inMemoryNotifications.unshift(record);
  if (inMemoryNotifications.length > 500) {
    inMemoryNotifications.pop();
  }
  const sql = getNeonSql();
  if (sql && isValidUuid(record.user_id)) {
    try {
      await sql`
        INSERT INTO public.notifications (
          id,
          user_id,
          title,
          message,
          type,
          metadata,
          is_read,
          created_at
        ) VALUES (
          ${record.id}::uuid,
          ${record.user_id}::uuid,
          ${record.title},
          ${record.message},
          ${record.type},
          ${JSON.stringify(record.metadata || {})}::jsonb,
          FALSE,
          ${record.created_at}
        )
      `;
    } catch (err) {
      console.warn("[Notifications] Failed inserting notification to Neon:", err);
    }
  }
  return record;
}
async function notifyReleaseStatusChange(params) {
  const { userId, releaseId, releaseTitle, status, reason, storeNames } = params;
  const normalized = (status || "").toLowerCase();
  let title = `Release Status Updated: ${releaseTitle}`;
  let message = `The status of "${releaseTitle}" has changed to ${status}.`;
  switch (normalized) {
    case "approved":
      title = `Release Approved: ${releaseTitle}`;
      message = `Great news! "${releaseTitle}" has been approved by the distribution review team and is queued for global store delivery.`;
      break;
    case "rejected":
    case "failed":
      title = `Action Required: "${releaseTitle}" Needs Attention`;
      message = reason ? `Your release "${releaseTitle}" was rejected: ${reason}. Please update your metadata or audio in your dashboard.` : `Your release "${releaseTitle}" was rejected during ingestion. Please check metadata and quality requirements in your dashboard.`;
      break;
    case "live":
    case "distributed":
    case "delivered":
      title = `Live on Stores: ${releaseTitle}`;
      message = storeNames && storeNames.length > 0 ? `"${releaseTitle}" is now live and streaming on ${storeNames.join(", ")} and 150+ stores worldwide!` : `"${releaseTitle}" is now live and streaming on Spotify, Apple Music, TikTok, Boomplay, and 150+ stores worldwide!`;
      break;
    case "under_review":
    case "in_review":
      title = `In Review: ${releaseTitle}`;
      message = `"${releaseTitle}" is currently undergoing audio fingerprinting and metadata review by our distribution team.`;
      break;
    case "processing":
    case "queued":
      title = `Processing: ${releaseTitle}`;
      message = `"${releaseTitle}" is being processed and packaged for DSP distribution.`;
      break;
  }
  return sendNotification({
    userId,
    title,
    message,
    type: "release_status",
    metadata: {
      releaseId,
      release_id: releaseId,
      release_title: releaseTitle,
      status: normalized,
      reason,
      storeNames
    }
  });
}
async function notifyPaymentConfirmation(params) {
  const { userId, transactionId, paymentType, amountZmw, amountUsd, releaseTitle, plan } = params;
  const usdText = amountUsd ? ` (~$${amountUsd.toFixed(2)} USD)` : "";
  let title = `Payment Confirmed: K${amountZmw} Received`;
  let message = `Payment of K${amountZmw}${usdText} was successfully confirmed (Tx: ${transactionId}).`;
  if (paymentType === "release" || paymentType === "ep" || paymentType === "album" || paymentType === "single") {
    const item = releaseTitle ? `for "${releaseTitle}"` : "for your music release";
    title = `Payment Confirmed: ${releaseTitle || "Music Release"}`;
    message = `Payment of K${amountZmw}${usdText} ${item} was successfully confirmed (Tx: ${transactionId}). Your release is now submitted for distribution review.`;
  } else if (paymentType === "promotion") {
    title = `Promotion Payment Confirmed: K${amountZmw}`;
    message = `Payment of K${amountZmw}${usdText} for your release promotion was successfully confirmed (Tx: ${transactionId}). Your 7-day featured campaign has been activated.`;
  } else if (paymentType === "premium") {
    title = `Premium Subscription Confirmed: K${amountZmw}`;
    message = `Payment of K${amountZmw}${usdText} for your ${plan || "Premium"} plan was successfully confirmed (Tx: ${transactionId}). Premium distribution features are now being unlocked.`;
  }
  return sendNotification({
    userId,
    title,
    message,
    type: "payment_confirmation",
    metadata: {
      transactionId,
      transaction_id: transactionId,
      payment_type: paymentType,
      amount: amountZmw,
      amount_zmw: amountZmw,
      amount_usd: amountUsd,
      release_title: releaseTitle,
      plan
    }
  });
}
async function notifyOnceSubmission(params) {
  const { userId, releaseTitle, onceReleaseId } = params;
  return sendNotification({
    userId,
    title: `Submission Queued: ${releaseTitle}`,
    message: `"${releaseTitle}" has been submitted to the ZedBute distribution network (Submission ID: ${onceReleaseId}). We will notify you once review is complete.`,
    type: "once_submission",
    metadata: {
      once_release_id: onceReleaseId,
      release_title: releaseTitle
    }
  });
}
async function getUserNotifications(userId) {
  const sql = getNeonSql();
  if (sql && isValidUuid(userId)) {
    try {
      const rows = await sql`
        SELECT id, user_id, title, message, type, is_read, created_at, metadata
        FROM public.notifications
        WHERE user_id = ${userId}::uuid
        ORDER BY created_at DESC
        LIMIT 50
      `;
      if (rows.length > 0) {
        return rows;
      }
    } catch (err) {
      console.warn("[Notifications] Failed reading notifications from Neon:", err);
    }
  }
  return inMemoryNotifications.filter((n) => n.user_id === userId);
}
async function markNotificationRead(notificationId, userId) {
  const match = inMemoryNotifications.find((n) => n.id === notificationId && n.user_id === userId);
  if (match) {
    match.is_read = true;
  }
  const sql = getNeonSql();
  if (sql && isValidUuid(notificationId) && isValidUuid(userId)) {
    try {
      await sql`
        UPDATE public.notifications
        SET is_read = TRUE
        WHERE id = ${notificationId}::uuid
          AND user_id = ${userId}::uuid
      `;
      return true;
    } catch (err) {
      console.warn("[Notifications] Failed updating notification read status:", err);
      return false;
    }
  }
  return true;
}
async function markAllNotificationsRead(userId) {
  for (const n of inMemoryNotifications) {
    if (n.user_id === userId) {
      n.is_read = true;
    }
  }
  const sql = getNeonSql();
  if (sql && isValidUuid(userId)) {
    try {
      await sql`
        UPDATE public.notifications
        SET is_read = TRUE
        WHERE user_id = ${userId}::uuid
      `;
      return true;
    } catch (err) {
      console.warn("[Notifications] Failed marking all notifications as read:", err);
      return false;
    }
  }
  return true;
}

// server/appRoutes.ts
init_runtimeEnv();
var REFERENCE_REGEX = /^[a-zA-Z0-9_.-]{6,120}$/;
var EMAIL_REGEX2 = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
var SPOTIFY_ARTISTS_URL = "https://artists.spotify.com";
var BOOMPLAY_CLAIM_URL = "https://www.boomplay.com/artists/claim";
var PLAYLIST_STATUS_LABEL = {
  approved: "Approved",
  rejected: "Rejected",
  changes_requested: "Changes Requested"
};
function escapeHtml(s) {
  return (s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function buildSpotifyClaimEmail(name, link) {
  const headerText = link ? `Your Spotify artist link on file: ${link}` : "We don't have your Spotify artist link on file yet \u2014 that's fine, you can find it during the steps below.";
  const headerHtml = link ? `<p>Your Spotify artist link on file: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>` : `<p>We don't have your Spotify artist link on file yet \u2014 that's fine, you'll find it during the steps below.</p>`;
  return {
    subject: "Your Spotify Artist Profile \u2014 How to Claim It",
    text: `Hi ${name},

Thanks for your Spotify artist profile claim request! Here's how to finish claiming your profile entirely on Spotify's own site.

${headerText}

HOW TO CLAIM YOUR PROFILE (do this yourself on Spotify):
1. Go to ${SPOTIFY_ARTISTS_URL}
2. Click "Log in" and sign in with YOUR OWN Spotify account (the one tied to your artist profile). We never log in for you and never ask for your Spotify password.
3. If prompted, search for your artist name and select your profile, or paste your Spotify artist link.
4. Follow Spotify's on-screen verification steps. Spotify will verify you \u2014 this usually happens one of two ways:
   - A verification CODE sent to the email/DSP linked to your distributor (DistroKid, TuneCore, CD Baby, etc.), OR
   - A short VIDEO selfie verification.
   This verification happens entirely on Spotify's side, NOT with ZedBute.
5. Once Spotify confirms you, your profile is claimed and you'll get access to Spotify for Artists.

IMPORTANT:
- ZedBute does NOT log into Spotify on your behalf and will NEVER ask for your Spotify login or password.
- The verification code or video step is handled by Spotify. If Spotify asks for it, complete it directly with them.
- If you get stuck, reply to this email and our team will guide you.

You're all set \u2014 go claim your profile!
\u2014 The ZedBute Team`,
    html: `<div style="font-family:Inter,Arial,sans-serif;color:#111;max-width:560px;margin:0 auto">
  <h2 style="color:#1DB954">Claim your Spotify Artist Profile</h2>
  <p>Hi ${escapeHtml(name)},</p>
  <p>Thanks for your Spotify artist profile claim request! Here's how to finish claiming your profile entirely on Spotify's own site.</p>
  ${headerHtml}
  <h3 style="margin-top:18px">How to claim (do this yourself on Spotify)</h3>
  <ol style="line-height:1.7">
    <li>Go to <a href="${SPOTIFY_ARTISTS_URL}" style="color:#1DB954">${SPOTIFY_ARTISTS_URL}</a></li>
    <li>Click <strong>Log in</strong> and sign in with <strong>YOUR OWN Spotify account</strong> (the one tied to your artist profile). We never log in for you and never ask for your Spotify password.</li>
    <li>If prompted, search for your artist name and select your profile, or paste your Spotify artist link.</li>
    <li>Follow Spotify's on-screen verification steps. Spotify verifies you one of two ways:
      <ul>
        <li>A verification <strong>code</strong> sent to the email/DSP linked to your distributor (DistroKid, TuneCore, CD Baby, etc.), or</li>
        <li>A short <strong>video</strong> selfie verification.</li>
      </ul>
      This happens entirely on Spotify's side, NOT with ZedBute.
    </li>
    <li>Once Spotify confirms you, your profile is claimed and you'll get access to Spotify for Artists.</li>
  </ol>
  <div style="background:#fff4e5;border:1px solid #f0c36d;border-radius:8px;padding:12px;margin-top:16px">
    <strong>Important:</strong> ZedBute does <strong>NOT</strong> log into Spotify on your behalf and will <strong>NEVER</strong> ask for your Spotify login or password. The verification code or video step is handled by Spotify \u2014 complete it directly with them.
  </div>
  <p style="margin-top:16px">If you get stuck, just reply to this email and our team will guide you.</p>
  <p>\u2014 The ZedBute Team</p>
</div>`
  };
}
function buildBoomplayClaimEmail(name, link) {
  const headerText = link ? `Your Boomplay artist link on file: ${link}` : "We don't have your Boomplay artist link on file yet \u2014 that's fine, you can find it during the steps below.";
  const headerHtml = link ? `<p>Your Boomplay artist link on file: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>` : `<p>We don't have your Boomplay artist link on file yet \u2014 that's fine, you'll find it during the steps below.</p>`;
  return {
    subject: "Your Boomplay Artist Profile \u2014 How to Claim It",
    text: `Hi ${name},

Thanks for your Boomplay artist profile claim request! Here's how to finish claiming your profile entirely on Boomplay's own site.

${headerText}

HOW TO CLAIM YOUR PROFILE (do this yourself on Boomplay):
1. Go to ${BOOMPLAY_CLAIM_URL}
2. Click "Log in" and sign in with YOUR OWN Boomplay account (the one tied to your artist profile). We never log in for you and never ask for your Boomplay password.
3. If prompted, search for your artist name and select your profile, or paste your Boomplay artist link.
4. Follow Boomplay's on-screen verification steps. Boomplay verifies you \u2014 this usually happens through the distributor/email linked to your account (e.g., DistroKid, TuneCore, CD Baby, or Boomplay's distribution service).
   This verification happens entirely on Boomplay's side, NOT with ZedBute.
5. Once Boomplay confirms you, your profile is claimed and you'll get access to Boomplay for Artists.

IMPORTANT:
- ZedBute does NOT log into Boomplay on your behalf and will NEVER ask for your Boomplay login or password.
- The verification step is handled by Boomplay. If Boomplay asks for it, complete it directly with them.
- If you get stuck, reply to this email and our team will guide you.

You're all set \u2014 go claim your profile!
\u2014 The ZedBute Team`,
    html: `<div style="font-family:Inter,Arial,sans-serif;color:#111;max-width:560px;margin:0 auto">
  <h2 style="color:#F7931E">Claim your Boomplay Artist Profile</h2>
  <p>Hi ${escapeHtml(name)},</p>
  <p>Thanks for your Boomplay artist profile claim request! Here's how to finish claiming your profile entirely on Boomplay's own site.</p>
  ${headerHtml}
  <h3 style="margin-top:18px">How to claim (do this yourself on Boomplay)</h3>
  <ol style="line-height:1.7">
    <li>Go to <a href="${BOOMPLAY_CLAIM_URL}" style="color:#F7931E">${BOOMPLAY_CLAIM_URL}</a></li>
    <li>Click <strong>Log in</strong> and sign in with <strong>YOUR OWN Boomplay account</strong> (the one tied to your artist profile). We never log in for you and never ask for your Boomplay password.</li>
    <li>If prompted, search for your artist name and select your profile, or paste your Boomplay artist link.</li>
    <li>Follow Boomplay's on-screen verification steps. Boomplay verifies you through the distributor/email linked to your account (DistroKid, TuneCore, CD Baby, or Boomplay's distribution service). This happens entirely on Boomplay's side, NOT with ZedBute.</li>
    <li>Once Boomplay confirms you, your profile is claimed and you'll get access to Boomplay for Artists.</li>
  </ol>
  <div style="background:#fff4e5;border:1px solid #f0c36d;border-radius:8px;padding:12px;margin-top:16px">
    <strong>Important:</strong> ZedBute does <strong>NOT</strong> log into Boomplay on your behalf and will <strong>NEVER</strong> ask for your Boomplay login or password. The verification step is handled by Boomplay \u2014 complete it directly with them.
  </div>
  <p style="margin-top:16px">If you get stuck, just reply to this email and our team will guide you.</p>
  <p>\u2014 The ZedBute Team</p>
</div>`
  };
}
async function verifyLencoPaymentHandler(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  const body = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : null;
  const reference = typeof body?.reference === "string" ? body.reference.trim() : "";
  if (!reference || !REFERENCE_REGEX.test(reference)) {
    return { status: 400, body: { error: "Invalid payment reference" } };
  }
  const expectedAmount = body?.amount !== void 0 ? Number(body.amount) : void 0;
  const expectedCurrency = typeof body?.currency === "string" ? body.currency.trim().toUpperCase() : "ZMW";
  const lencoSecret = getEnvVar("LENCO_SECRET_KEY", env);
  if (!lencoSecret) {
    return {
      status: 503,
      body: { error: "LENCO_SECRET_KEY is not configured on the server" }
    };
  }
  const lencoBaseUrl = (getEnvVar("LENCO_BASE_URL", env) || "https://api.lenco.co").replace(/\/+$/, "");
  try {
    const lencoResponse = await fetch(
      `${lencoBaseUrl}/access/v2/collections/status/${encodeURIComponent(reference)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${lencoSecret}`,
          Accept: "application/json"
        }
      }
    );
    const rawPayload = await lencoResponse.json().catch(() => ({}));
    if (!lencoResponse.ok) {
      return {
        status: lencoResponse.status === 404 ? 404 : 502,
        body: { error: rawPayload?.message || "Failed verifying payment with Lenco" }
      };
    }
    const txStatus = String(rawPayload?.data?.status || "").toLowerCase();
    const txCurrency = String(rawPayload?.data?.currency || "ZMW").toUpperCase();
    const txAmount = rawPayload?.data?.amount !== void 0 ? Number(rawPayload.data.amount) : NaN;
    if (txStatus === "successful" && expectedAmount !== void 0 && Number.isFinite(expectedAmount) && expectedAmount > 0 && Number.isFinite(txAmount) && txAmount + 0.01 < expectedAmount) {
      return {
        status: 400,
        body: { error: "Paid amount is less than the required release/service fee" }
      };
    }
    if (txStatus === "successful" && expectedCurrency && txCurrency && txCurrency !== expectedCurrency) {
      return {
        status: 400,
        body: { error: `Unexpected payment currency (${txCurrency})` }
      };
    }
    return {
      status: 200,
      body: {
        status: txStatus || "unknown",
        message: rawPayload?.message,
        data: rawPayload.data || {}
      }
    };
  } catch (err) {
    console.error("[Verify Lenco] Upstream request failed:", err?.message || err);
    return {
      status: 502,
      body: { error: "Could not reach Lenco to verify payment. Please try again." }
    };
  }
}
async function sendClaimInstructionsHandler(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  const body = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : null;
  const platform = body?.platform === "boomplay" ? "boomplay" : body?.platform === "spotify" ? "spotify" : "";
  const toEmail = typeof body?.to_email === "string" ? body.to_email.trim() : "";
  const toName = typeof body?.to_name === "string" ? body.to_name.trim() || "Artist" : "Artist";
  const claimId = typeof body?.claim_id === "string" ? body.claim_id.trim() : "";
  const profileLink = typeof body?.profile_link === "string" ? body.profile_link.trim() : typeof body?.spotify_link === "string" ? body.spotify_link.trim() : typeof body?.boomplay_link === "string" ? body.boomplay_link.trim() : "";
  if (!platform || !toEmail || !EMAIL_REGEX2.test(toEmail)) {
    return { status: 400, body: { error: "Valid platform and recipient email are required" } };
  }
  const sql = getNeonSql(env);
  if (!auth.user.isAdmin) {
    if (claimId && sql && isValidUuid(claimId)) {
      const rows = platform === "spotify" ? await sql`SELECT user_id FROM public.spotify_claims WHERE id = ${claimId}::uuid LIMIT 1` : await sql`SELECT user_id FROM public.boomplay_claims WHERE id = ${claimId}::uuid LIMIT 1`;
      if (rows.length === 0 || String(rows[0].user_id) !== auth.user.id) {
        return { status: 403, body: { error: "You do not have permission to access this claim" } };
      }
    } else if (auth.user.email && auth.user.email.toLowerCase() !== toEmail.toLowerCase()) {
      return { status: 403, body: { error: "You can only send instructions to your own email" } };
    }
  }
  const resendKey = getEnvVar("RESEND_API_KEY", env);
  if (!resendKey) {
    return { status: 503, body: { error: "RESEND_API_KEY is not configured on the server" } };
  }
  const from = getEnvVar("RESEND_FROM", env) || "ZedBute <noreply@zedbute.com>";
  const emailContent = platform === "boomplay" ? buildBoomplayClaimEmail(toName, profileLink) : buildSpotifyClaimEmail(toName, profileLink);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${resendKey}`
    },
    body: JSON.stringify({
      from,
      to: [toEmail],
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text
    })
  });
  const resData = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { status: 502, body: { error: resData?.message || "Failed to send claim email" } };
  }
  if (claimId && sql && isValidUuid(claimId) && auth.user.isAdmin) {
    if (platform === "spotify") {
      await sql`UPDATE public.spotify_claims SET claim_status = 'Instructions Sent', updated_at = now() WHERE id = ${claimId}::uuid`;
    } else {
      await sql`UPDATE public.boomplay_claims SET claim_status = 'Instructions Sent', updated_at = now() WHERE id = ${claimId}::uuid`;
    }
  }
  return { status: 200, body: { success: true, id: resData?.id } };
}
async function notifyPlaylistSubmissionHandler(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  const body = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : null;
  const batchId = typeof body?.batchId === "string" ? body.batchId.trim() : "";
  if (!batchId) {
    return { status: 400, body: { error: "Missing batchId" } };
  }
  const sql = getNeonSql(env);
  if (!sql) {
    return { status: 503, body: { error: "DATABASE_URL is not configured on the server" } };
  }
  const subs = auth.user.isAdmin ? await sql`
        SELECT ps.id, ps.song_title, ps.artist_name, ps.release_link, p.name AS playlist_name
        FROM public.playlist_submissions ps
        LEFT JOIN public.playlists p ON p.id = ps.playlist_id
        WHERE ps.payment_batch_id = ${batchId}
      ` : await sql`
        SELECT ps.id, ps.song_title, ps.artist_name, ps.release_link, p.name AS playlist_name
        FROM public.playlist_submissions ps
        LEFT JOIN public.playlists p ON p.id = ps.playlist_id
        WHERE ps.payment_batch_id = ${batchId}
          AND ps.artist_id = ${auth.user.id}::uuid
      `;
  if (subs.length === 0) {
    return { status: 200, body: { success: true, sent: false } };
  }
  const resendKey = getEnvVar("RESEND_API_KEY", env);
  if (!resendKey) {
    return { status: 503, body: { error: "RESEND_API_KEY is not configured on the server" } };
  }
  const from = getEnvVar("RESEND_FROM", env) || "ZedBute <noreply@zedbute.com>";
  const adminEmail = getEnvVar("ADMIN_EMAIL", env) || "admin@zedbute.com";
  const rows = subs.map(
    (s) => `- "${String(s.song_title)}" by ${String(s.artist_name)} \u2192 ${String(s.playlist_name || "Unknown playlist")} (${String(s.release_link)})`
  ).join("\n");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${resendKey}`
    },
    body: JSON.stringify({
      from,
      to: [adminEmail],
      subject: `New playlist submission ready for review (${subs.length})`,
      text: `A new playlist submission was paid and is ready for review.

${rows}

Log in to the admin panel to review.`,
      html: `<div style="font-family:Inter,Arial,sans-serif;max-width:560px"><h2 style="color:#F7931E">New playlist submission</h2><p>A new playlist submission was paid and is ready for review.</p><pre style="background:#f6f6f6;padding:12px;border-radius:8px">${escapeHtml(rows)}</pre><p>Log in to the admin panel to review.</p></div>`
    })
  });
  if (!res.ok) {
    const errPayload = await res.json().catch(() => ({}));
    return { status: 502, body: { error: errPayload?.message || "Failed to send notification email" } };
  }
  return { status: 200, body: { success: true, sent: true } };
}
async function notifyPlaylistStatusHandler(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (!auth.user.isAdmin) {
    return { status: 403, body: { error: "Administrator access required" } };
  }
  const body = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : null;
  const submissionId = typeof body?.submissionId === "string" ? body.submissionId.trim() : "";
  const status = typeof body?.status === "string" ? body.status.trim() : "";
  const notes = typeof body?.notes === "string" ? body.notes.trim() : "";
  if (!isValidUuid(submissionId) || !status) {
    return { status: 400, body: { error: "Valid submissionId and status are required" } };
  }
  const sql = getNeonSql(env);
  if (!sql) {
    return { status: 503, body: { error: "DATABASE_URL is not configured on the server" } };
  }
  const rows = await sql`
    SELECT
      ps.id,
      ps.song_title,
      ps.artist_id,
      ps.artist_name,
      p.name AS playlist_name,
      pr.email AS artist_email,
      pr.full_name AS artist_full_name,
      pr.artist_name AS profile_artist_name
    FROM public.playlist_submissions ps
    LEFT JOIN public.playlists p ON p.id = ps.playlist_id
    LEFT JOIN public.profiles pr ON pr.id = ps.artist_id
    WHERE ps.id = ${submissionId}::uuid
    LIMIT 1
  `;
  if (rows.length === 0) {
    return { status: 404, body: { error: "Submission not found" } };
  }
  const sub = rows[0];
  const label = PLAYLIST_STATUS_LABEL[status] || status;
  const toEmail = typeof sub.artist_email === "string" ? sub.artist_email : "";
  const artistName = String(
    sub.profile_artist_name || sub.artist_full_name || sub.artist_name || "Artist"
  ).trim();
  const playlistName = String(sub.playlist_name || "our playlist");
  const songTitle = String(sub.song_title || "Your track");
  const resendKey = getEnvVar("RESEND_API_KEY", env);
  const from = getEnvVar("RESEND_FROM", env) || "ZedBute <noreply@zedbute.com>";
  if (toEmail && resendKey) {
    const noteLine = notes ? `

Note from our team:
${notes}` : "";
    const text = `Hi ${artistName},

Your submission for "${songTitle}" to ${playlistName} has been updated to: ${label}.${noteLine}

You can view your submission status anytime on your ZedBute dashboard.

\u2014 The ZedBute Team`;
    const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:560px"><h2 style="color:#F7931E">Submission ${escapeHtml(label)}</h2><p>Hi ${escapeHtml(artistName)},</p><p>Your submission for <strong>"${escapeHtml(songTitle)}"</strong> to <strong>${escapeHtml(playlistName)}</strong> has been updated to: <strong>${escapeHtml(label)}</strong>.</p>${notes ? `<div style="background:#f6f6f6;border-radius:8px;padding:12px;margin:12px 0"><strong>Note from our team:</strong><br/>${escapeHtml(notes)}</div>` : ""}<p>You can view your submission status anytime on your ZedBute dashboard.</p><p>\u2014 The ZedBute Team</p></div>`;
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendKey}`
      },
      body: JSON.stringify({
        from,
        to: [toEmail],
        subject: `Your ZedBute playlist submission was ${label}`,
        text,
        html
      })
    }).catch((err) => console.warn("[Playlist Status Email] Error:", err));
  }
  await sql`
    INSERT INTO public.notifications (user_id, title, message, type)
    VALUES (
      ${String(sub.artist_id)}::uuid,
      ${`Playlist submission ${label}`},
      ${`Your submission for "${songTitle}" to ${playlistName} was ${label}.${notes ? ` Note: ${notes}` : ""}`},
      'playlist_status'
    )
  `;
  return { status: 200, body: { success: true } };
}
async function completePayoutHandler(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (!auth.user.isAdmin) {
    return { status: 403, body: { error: "Administrator access required" } };
  }
  const body = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : null;
  const payoutRequestId = typeof body?.payoutRequestId === "string" ? body.payoutRequestId.trim() : "";
  const rejectionReason = typeof body?.rejectionReason === "string" && body.rejectionReason.trim() ? body.rejectionReason.trim() : null;
  if (!isValidUuid(payoutRequestId)) {
    return { status: 400, body: { error: "Valid payoutRequestId is required" } };
  }
  const sql = getNeonSql(env);
  if (!sql) {
    return { status: 503, body: { error: "DATABASE_URL is not configured on the server" } };
  }
  const existing = await sql`
    SELECT id, user_id, amount, status
    FROM public.payout_requests
    WHERE id = ${payoutRequestId}::uuid
    LIMIT 1
  `;
  if (existing.length === 0) {
    return { status: 404, body: { error: "Payout request not found" } };
  }
  const requestRow = existing[0];
  if (String(requestRow.status) !== "pending") {
    return { status: 409, body: { error: "Payout request is no longer pending" } };
  }
  if (rejectionReason) {
    const rejected = await sql`
      UPDATE public.payout_requests
      SET status = 'rejected',
          rejection_reason = ${rejectionReason},
          updated_at = now()
      WHERE id = ${payoutRequestId}::uuid
        AND status = 'pending'
      RETURNING id AS payout_request_id, status AS new_status
    `;
    if (rejected.length === 0) {
      return { status: 409, body: { error: "Payout request state changed concurrently" } };
    }
    return {
      status: 200,
      body: {
        success: true,
        payout_request_id: String(rejected[0].payout_request_id),
        new_status: String(rejected[0].new_status),
        new_balance: null,
        new_total_withdrawn: null
      }
    };
  }
  const completedRows = await sql`
    WITH target_req AS (
      SELECT id, user_id, amount
      FROM public.payout_requests
      WHERE id = ${payoutRequestId}::uuid
        AND status = 'pending'
      FOR UPDATE
    ),
    updated_wallet AS (
      UPDATE public.artist_royalties ar
      SET current_balance = ar.current_balance - tr.amount,
          total_withdrawn = ar.total_withdrawn + tr.amount,
          updated_at = now()
      FROM target_req tr
      WHERE ar.user_id = tr.user_id
        AND ar.current_balance >= tr.amount
      RETURNING ar.user_id, ar.current_balance, ar.total_withdrawn
    ),
    updated_req AS (
      UPDATE public.payout_requests pr
      SET status = 'completed',
          updated_at = now()
      FROM updated_wallet uw
      WHERE pr.id = ${payoutRequestId}::uuid
        AND pr.user_id = uw.user_id
      RETURNING pr.id AS payout_request_id, pr.status AS new_status
    )
    SELECT
      ur.payout_request_id,
      ur.new_status,
      uw.current_balance AS new_balance,
      uw.total_withdrawn AS new_total_withdrawn
    FROM updated_req ur
    JOIN updated_wallet uw ON TRUE
  `;
  if (completedRows.length === 0) {
    return {
      status: 400,
      body: { error: "Insufficient artist wallet balance or artist wallet not found" }
    };
  }
  const row = completedRows[0];
  return {
    status: 200,
    body: {
      success: true,
      payout_request_id: String(row.payout_request_id),
      new_status: String(row.new_status),
      new_balance: Number(row.new_balance),
      new_total_withdrawn: Number(row.new_total_withdrawn)
    }
  };
}
async function creditWalletHandler(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (!auth.user.isAdmin) {
    return { status: 403, body: { error: "Administrator access required" } };
  }
  const body = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : null;
  const targetUserId = typeof body?.userId === "string" ? body.userId.trim() : "";
  const amount = Number(body?.amount);
  if (!isValidUuid(targetUserId)) {
    return { status: 400, body: { error: "Valid userId is required" } };
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return { status: 400, body: { error: "Credit amount must be greater than 0" } };
  }
  const sql = getNeonSql(env);
  if (!sql) {
    return { status: 503, body: { error: "DATABASE_URL is not configured on the server" } };
  }
  const roundedAmount = Math.round(amount * 100) / 100;
  const [, updatedRows] = await sql.transaction((txn) => [
    txn`
      INSERT INTO public.artist_royalties (user_id, total_earned, current_balance, total_withdrawn)
      VALUES (${targetUserId}::uuid, 0, 0, 0)
      ON CONFLICT (user_id) DO NOTHING
    `,
    txn`
      UPDATE public.artist_royalties
      SET total_earned = total_earned + ${roundedAmount},
          current_balance = current_balance + ${roundedAmount},
          updated_at = now()
      WHERE user_id = ${targetUserId}::uuid
      RETURNING id AS wallet_id, total_earned AS new_total_earned, current_balance AS new_balance
    `
  ]);
  if (!updatedRows || updatedRows.length === 0) {
    return { status: 500, body: { error: "Failed to credit artist wallet" } };
  }
  const row = updatedRows[0];
  return {
    status: 200,
    body: {
      success: true,
      wallet_id: String(row.wallet_id),
      new_total_earned: Number(row.new_total_earned),
      new_balance: Number(row.new_balance)
    }
  };
}
async function approvePremiumHandler(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (!auth.user.isAdmin) {
    return { status: 403, body: { error: "Administrator access required" } };
  }
  const body = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : null;
  const subscriptionId = typeof body?.subscriptionId === "string" ? body.subscriptionId.trim() : "";
  if (!isValidUuid(subscriptionId)) {
    return { status: 400, body: { error: "Valid subscriptionId is required" } };
  }
  const sql = getNeonSql(env);
  if (!sql) {
    return { status: 503, body: { error: "DATABASE_URL is not configured on the server" } };
  }
  const updated = await sql`
    UPDATE public.premium_subscriptions
    SET status = 'approved',
        payment_status = 'completed',
        approved_at = now(),
        expires_at = CASE
          WHEN plan = 'yearly' THEN now() + interval '1 year'
          ELSE now() + interval '1 month'
        END
    WHERE id = ${subscriptionId}::uuid
    RETURNING id, user_id, plan, status, approved_at, expires_at
  `;
  if (updated.length === 0) {
    return { status: 404, body: { error: "Subscription not found" } };
  }
  return {
    status: 200,
    body: {
      success: true,
      subscription: updated[0]
    }
  };
}
var releasePermissionsEnsured = false;
async function ensureReleaseTableAccess(sql) {
  if (releasePermissionsEnsured) return;
  try {
    await sql`
      DO $$
      BEGIN
        BEGIN
          GRANT USAGE ON SCHEMA public TO PUBLIC;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          GRANT ALL ON TABLE public.profiles TO PUBLIC;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          GRANT ALL ON TABLE public.music_releases TO PUBLIC;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          GRANT ALL ON TABLE public.release_tracks TO PUBLIC;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          GRANT ALL ON TABLE public.notifications TO PUBLIC;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          ALTER TABLE public.music_releases DISABLE ROW LEVEL SECURITY;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          ALTER TABLE public.release_tracks DISABLE ROW LEVEL SECURITY;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          ALTER TABLE public.music_releases DROP CONSTRAINT IF EXISTS music_releases_status_check;
          ALTER TABLE public.music_releases ADD CONSTRAINT music_releases_status_check
            CHECK (status = ANY (ARRAY[
              'draft'::text,
              'unpaid'::text,
              'pending'::text,
              'pending_submission'::text,
              'queued'::text,
              'under_review'::text,
              'in_review'::text,
              'processing'::text,
              'approved'::text,
              'delivered'::text,
              'distributed'::text,
              'live'::text,
              'rejected'::text,
              'failed'::text
            ]));
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          ALTER TABLE public.music_releases ADD COLUMN IF NOT EXISTS admin_comments TEXT;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          ALTER TABLE public.music_releases ADD COLUMN IF NOT EXISTS distributed_at TIMESTAMPTZ;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
        BEGIN
          ALTER TABLE public.music_releases ADD COLUMN IF NOT EXISTS completion_email_sent_at TIMESTAMPTZ;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
      END $$;
    `;
    releasePermissionsEnsured = true;
  } catch {
  }
}
async function listUserReleasesHandler(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  const sql = getNeonSql(env);
  if (!sql) {
    return {
      status: 200,
      body: { releases: [] }
    };
  }
  await ensureReleaseTableAccess(sql);
  const releases = await sql`
    SELECT
      id,
      user_id,
      title,
      artist_name,
      release_type,
      release_date,
      cover_art_url,
      status,
      genre,
      admin_comments,
      updated_at,
      created_at
    FROM public.music_releases
    WHERE user_id = ${auth.user.id}::uuid
    ORDER BY created_at DESC
  `;
  return {
    status: 200,
    body: {
      success: true,
      releases
    }
  };
}
async function submitReleaseHandler(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  const rawBody = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : null;
  if (!rawBody) {
    return { status: 400, body: { error: "Invalid request payload" } };
  }
  const title = typeof rawBody.title === "string" ? rawBody.title.trim() : "";
  const artistName = typeof rawBody.artistName === "string" ? rawBody.artistName.trim() : "";
  const producerName = typeof rawBody.producerName === "string" ? rawBody.producerName.trim() : "";
  const legalName = typeof rawBody.legalName === "string" ? rawBody.legalName.trim() : "";
  const genre = typeof rawBody.genre === "string" ? rawBody.genre.trim() : "Afrobeats";
  const releaseType = rawBody.releaseType === "ep" || rawBody.releaseType === "album" ? rawBody.releaseType : "single";
  const releaseDate = typeof rawBody.releaseDate === "string" && rawBody.releaseDate.trim() ? rawBody.releaseDate.trim() : null;
  const coverArtUrl = typeof rawBody.coverArtUrl === "string" ? rawBody.coverArtUrl.trim() : null;
  const audioUrl = typeof rawBody.audioUrl === "string" ? rawBody.audioUrl.trim() : null;
  const rightsConfirmed = Boolean(rawBody.rightsConfirmed ?? true);
  const editingReleaseId = typeof rawBody.releaseId === "string" && isValidUuid(rawBody.releaseId) ? rawBody.releaseId.trim() : null;
  const languages = Array.isArray(rawBody.language) ? rawBody.language.map(String).filter(Boolean) : ["English"];
  const rawTracks = Array.isArray(rawBody.tracks) ? rawBody.tracks : [];
  if (!title || !artistName) {
    return { status: 400, body: { error: "Title and Artist Name are required" } };
  }
  const sql = getNeonSql(env);
  if (!sql) {
    return {
      status: 503,
      body: { error: "Database connection (DATABASE_URL) is not configured on the server." }
    };
  }
  await ensureReleaseTableAccess(sql);
  try {
    await sql`
      INSERT INTO public.profiles (id, email, updated_at)
      VALUES (${auth.user.id}::uuid, ${auth.user.email || null}, NOW())
      ON CONFLICT (id) DO NOTHING
    `;
  } catch {
  }
  try {
    if (editingReleaseId) {
      const updated = await sql`
        UPDATE public.music_releases
        SET
          title = ${title},
          artist_name = ${artistName},
          producer_name = ${producerName || null},
          legal_name = ${legalName || null},
          language = ${languages},
          genre = ${genre},
          release_date = ${releaseDate ? releaseDate : null},
          cover_art_url = COALESCE(${coverArtUrl}, cover_art_url),
          audio_url = COALESCE(${audioUrl}, audio_url),
          rights_confirmed = ${rightsConfirmed},
          updated_at = NOW()
        WHERE id = ${editingReleaseId}::uuid
          AND (user_id = ${auth.user.id}::uuid OR ${auth.user.isAdmin})
        RETURNING id, title, artist_name, status
      `;
      if (updated.length === 0) {
        return { status: 404, body: { error: "Release not found or unauthorized to edit" } };
      }
      if (rawTracks.length > 0) {
        for (let i = 0; i < rawTracks.length; i++) {
          const tr = rawTracks[i];
          const trackId = typeof tr.id === "string" && isValidUuid(tr.id) ? tr.id.trim() : null;
          const trackTitle = typeof tr.title === "string" && tr.title.trim() ? tr.title.trim() : `Track ${i + 1}`;
          const trackAudioUrl = typeof tr.audioUrl === "string" && tr.audioUrl.trim() ? tr.audioUrl.trim() : null;
          const durationSecs = Number(tr.durationSeconds);
          const validDuration = Number.isFinite(durationSecs) && durationSecs > 0 ? Math.round(durationSecs) : null;
          if (trackId) {
            await sql`
              UPDATE public.release_tracks
              SET
                track_number = ${i + 1},
                title = ${trackTitle},
                audio_url = COALESCE(${trackAudioUrl}, audio_url),
                duration_seconds = COALESCE(${validDuration}, duration_seconds)
              WHERE id = ${trackId}::uuid
                AND release_id = ${editingReleaseId}::uuid
            `;
          } else {
            const existingByNumber = await sql`
              UPDATE public.release_tracks
              SET
                title = ${trackTitle},
                audio_url = COALESCE(${trackAudioUrl}, audio_url),
                duration_seconds = COALESCE(${validDuration}, duration_seconds)
              WHERE release_id = ${editingReleaseId}::uuid
                AND track_number = ${i + 1}
              RETURNING id
            `;
            if (existingByNumber.length === 0 && trackAudioUrl) {
              await sql`
                INSERT INTO public.release_tracks (
                  release_id,
                  track_number,
                  title,
                  audio_url,
                  duration_seconds
                ) VALUES (
                  ${editingReleaseId}::uuid,
                  ${i + 1},
                  ${trackTitle},
                  ${trackAudioUrl},
                  ${validDuration}
                )
              `;
            }
          }
        }
      }
      return {
        status: 200,
        body: {
          success: true,
          release: {
            id: updated[0].id,
            title: updated[0].title,
            artist_name: updated[0].artist_name,
            status: updated[0].status
          }
        }
      };
    }
    const inserted = await sql`
      INSERT INTO public.music_releases (
        user_id,
        title,
        artist_name,
        producer_name,
        legal_name,
        language,
        release_type,
        genre,
        release_date,
        cover_art_url,
        audio_url,
        rights_confirmed,
        status,
        upload_progress,
        created_at,
        updated_at
      ) VALUES (
        ${auth.user.id}::uuid,
        ${title},
        ${artistName},
        ${producerName || null},
        ${legalName || null},
        ${languages},
        ${releaseType},
        ${genre},
        ${releaseDate ? releaseDate : null},
        ${coverArtUrl},
        ${audioUrl},
        ${rightsConfirmed},
        'unpaid',
        0,
        NOW(),
        NOW()
      )
      RETURNING id, title, artist_name, status
    `;
    if (inserted.length === 0) {
      return { status: 500, body: { error: "Failed to create music release record" } };
    }
    const releaseId = inserted[0].id;
    if (rawTracks.length > 0) {
      for (let i = 0; i < rawTracks.length; i++) {
        const tr = rawTracks[i];
        const trackTitle = typeof tr.title === "string" && tr.title.trim() ? tr.title.trim() : `Track ${i + 1}`;
        const trackAudioUrl = typeof tr.audioUrl === "string" ? tr.audioUrl.trim() : null;
        const durationSecs = Number(tr.durationSeconds);
        const validDuration = Number.isFinite(durationSecs) && durationSecs > 0 ? Math.round(durationSecs) : null;
        await sql`
          INSERT INTO public.release_tracks (
            release_id,
            track_number,
            title,
            audio_url,
            duration_seconds
          ) VALUES (
            ${releaseId}::uuid,
            ${i + 1},
            ${trackTitle},
            ${trackAudioUrl},
            ${validDuration}
          )
        `;
      }
    }
    return {
      status: 200,
      body: {
        success: true,
        release: {
          id: releaseId,
          title: inserted[0].title,
          artist_name: inserted[0].artist_name,
          status: inserted[0].status
        }
      }
    };
  } catch (err) {
    console.error("[Submit Release Route] Error:", err?.message || err);
    return {
      status: 500,
      body: { error: `Failed to save release: ${err?.message || "Database error"}` }
    };
  }
}
async function markReleasePendingHandler(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  const rawBody = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : null;
  const releaseId = typeof rawBody?.releaseId === "string" && isValidUuid(rawBody.releaseId) ? rawBody.releaseId.trim() : "";
  if (!releaseId) {
    return { status: 400, body: { error: "Valid releaseId is required" } };
  }
  const sql = getNeonSql(env);
  if (!sql) {
    return { status: 503, body: { error: "Database connection (DATABASE_URL) is not configured on the server." } };
  }
  await ensureReleaseTableAccess(sql);
  const updated = await sql`
    UPDATE public.music_releases
    SET status = 'pending',
        updated_at = NOW()
    WHERE id = ${releaseId}::uuid
      AND (user_id = ${auth.user.id}::uuid OR ${auth.user.isAdmin})
    RETURNING id, status
  `;
  if (updated.length === 0) {
    return { status: 404, body: { error: "Release not found or unauthorized" } };
  }
  return {
    status: 200,
    body: {
      success: true,
      release: updated[0]
    }
  };
}
var ALLOWED_ADMIN_REVIEW_STATUSES = /* @__PURE__ */ new Set([
  "pending",
  "in_review",
  "delivered",
  "rejected"
]);
async function listAdminReleasesHandler(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (!auth.user.isAdmin) {
    return { status: 403, body: { error: "Administrator access required" } };
  }
  const sql = getNeonSql(env);
  if (!sql) {
    return {
      status: 200,
      body: { releases: [] }
    };
  }
  await ensureReleaseTableAccess(sql);
  const releases = await sql`
    SELECT
      mr.id,
      mr.user_id,
      mr.title,
      mr.artist_name,
      mr.producer_name,
      mr.legal_name,
      mr.language,
      mr.release_type,
      mr.genre,
      mr.release_date,
      mr.cover_art_url,
      mr.audio_url,
      mr.rights_confirmed,
      mr.status,
      mr.upload_progress,
      mr.admin_comments,
      mr.distributed_at,
      mr.completion_email_sent_at,
      mr.created_at,
      mr.updated_at,
      p.email AS profile_email,
      COALESCE(p.artist_name, p.full_name) AS profile_name
    FROM public.music_releases mr
    LEFT JOIN public.profiles p ON p.id = mr.user_id
    WHERE COALESCE(LOWER(mr.status), 'pending') <> 'unpaid'
    ORDER BY mr.created_at DESC
  `;
  const tracks = await sql`
    SELECT
      rt.id,
      rt.release_id,
      rt.track_number,
      rt.title,
      rt.audio_url,
      rt.duration_seconds
    FROM public.release_tracks rt
    JOIN public.music_releases mr ON mr.id = rt.release_id
    WHERE COALESCE(LOWER(mr.status), 'pending') <> 'unpaid'
    ORDER BY rt.track_number ASC
  `.catch(() => []);
  const tracksByRelease = /* @__PURE__ */ new Map();
  for (const tr of tracks) {
    const rid = String(tr.release_id || "");
    if (!rid) continue;
    const list = tracksByRelease.get(rid) || [];
    list.push(tr);
    tracksByRelease.set(rid, list);
  }
  const merged = releases.map((r) => ({
    ...r,
    tracks: tracksByRelease.get(String(r.id)) || []
  }));
  return {
    status: 200,
    body: { releases: merged }
  };
}
async function reviewAdminReleaseHandler(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  if (!auth.user.isAdmin) {
    return { status: 403, body: { error: "Administrator access required" } };
  }
  const rawBody = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : null;
  const releaseId = typeof rawBody?.releaseId === "string" && isValidUuid(rawBody.releaseId) ? rawBody.releaseId.trim() : "";
  if (!releaseId) {
    return { status: 400, body: { error: "Valid releaseId is required" } };
  }
  const requestedStatus = typeof rawBody?.status === "string" ? rawBody.status.trim().toLowerCase() : "";
  if (requestedStatus && !ALLOWED_ADMIN_REVIEW_STATUSES.has(requestedStatus)) {
    return {
      status: 400,
      body: { error: "Status must be pending, in_review, delivered, or rejected" }
    };
  }
  const comments = typeof rawBody?.comments === "string" ? rawBody.comments.trim() : null;
  const sql = getNeonSql(env);
  if (!sql) {
    return {
      status: 503,
      body: { error: "Database connection (DATABASE_URL) is not configured on the server." }
    };
  }
  await ensureReleaseTableAccess(sql);
  const existingRows = await sql`
    SELECT id, user_id, title, artist_name, producer_name, legal_name, genre, release_date, language, status, upload_progress, admin_comments
    FROM public.music_releases
    WHERE id = ${releaseId}::uuid
    LIMIT 1
  `;
  if (existingRows.length === 0) {
    return { status: 404, body: { error: "Release not found" } };
  }
  const existing = existingRows[0];
  const nextStatus = requestedStatus || String(existing.status || "pending");
  const nextProgress = nextStatus === "delivered" ? 100 : nextStatus === "in_review" ? 50 : nextStatus === "rejected" || nextStatus === "pending" ? 0 : Number(existing.upload_progress ?? 0);
  const nextTitle = typeof rawBody?.title === "string" && rawBody.title.trim() ? rawBody.title.trim() : String(existing.title);
  const nextArtistName = typeof rawBody?.artistName === "string" && rawBody.artistName.trim() ? rawBody.artistName.trim() : String(existing.artist_name);
  const nextProducerName = rawBody?.producerName !== void 0 ? typeof rawBody.producerName === "string" && rawBody.producerName.trim() ? rawBody.producerName.trim() : null : existing.producer_name;
  const nextLegalName = rawBody?.legalName !== void 0 ? typeof rawBody.legalName === "string" && rawBody.legalName.trim() ? rawBody.legalName.trim() : null : existing.legal_name;
  const nextGenre = typeof rawBody?.genre === "string" && rawBody.genre.trim() ? rawBody.genre.trim() : existing.genre;
  const nextReleaseDate = rawBody?.releaseDate !== void 0 ? typeof rawBody.releaseDate === "string" && rawBody.releaseDate.trim() ? rawBody.releaseDate.trim() : null : existing.release_date;
  const nextLanguage = Array.isArray(rawBody?.language) ? rawBody.language.map(String).filter(Boolean) : existing.language;
  const nextComments = rawBody?.comments !== void 0 ? comments || null : existing.admin_comments;
  const updated = await sql`
    UPDATE public.music_releases
    SET title = ${nextTitle},
        artist_name = ${nextArtistName},
        producer_name = ${nextProducerName},
        legal_name = ${nextLegalName},
        genre = ${nextGenre},
        release_date = ${nextReleaseDate},
        language = ${nextLanguage},
        status = ${nextStatus},
        upload_progress = ${nextProgress},
        admin_comments = ${nextComments},
        distributed_at = CASE
          WHEN ${nextStatus} = 'delivered' THEN COALESCE(distributed_at, NOW())
          ELSE distributed_at
        END,
        updated_at = NOW()
    WHERE id = ${releaseId}::uuid
    RETURNING id, user_id, title, artist_name, status, upload_progress, admin_comments, distributed_at, completion_email_sent_at
  `;
  if (Array.isArray(rawBody?.tracks)) {
    for (const item of rawBody.tracks) {
      if (!item || typeof item !== "object") continue;
      const tr = item;
      const trId = typeof tr.id === "string" && isValidUuid(tr.id) ? tr.id.trim() : "";
      const trTitle = typeof tr.title === "string" ? tr.title.trim() : "";
      if (trId && trTitle) {
        await sql`
          UPDATE public.release_tracks
          SET title = ${trTitle}
          WHERE id = ${trId}::uuid AND release_id = ${releaseId}::uuid
        `;
      }
    }
  }
  const prevStatus = String(existing.status || "").toLowerCase();
  const statusChangedToNotifiable = requestedStatus && requestedStatus !== prevStatus && ["in_review", "delivered", "rejected"].includes(requestedStatus);
  if (statusChangedToNotifiable || requestedStatus === "rejected" && comments) {
    await notifyReleaseStatusChange({
      userId: String(existing.user_id),
      releaseId,
      releaseTitle: nextTitle,
      status: nextStatus,
      reason: nextComments || void 0
    }).catch(() => {
    });
  }
  return {
    status: 200,
    body: {
      success: true,
      release: updated[0]
    }
  };
}

// server/once/routes.ts
import crypto8 from "node:crypto";

// server/once/client.ts
function sanitizeProviderMessage(msg) {
  if (!msg) return "";
  return msg.replace(/https?:\/\/(?:beta\.)?once\.app\S*/gi, "ZedBute Distribution").replace(/once\.app/gi, "ZedBute Distribution").replace(/\bONCE\s+MCP\b/gi, "ZedBute Analytics").replace(/\bONCE\s+API\b/gi, "ZedBute Distribution").replace(/\bONCE\b/g, "ZedBute Distribution");
}
var OnceApiError = class extends Error {
  status;
  type;
  code;
  retryAfterSeconds;
  details;
  constructor(err) {
    super(sanitizeProviderMessage(err.message) || `Distribution service error ${err.status}`);
    this.name = "OnceApiError";
    this.status = err.status;
    this.type = err.type;
    this.code = err.code;
    this.retryAfterSeconds = err.retryAfterSeconds;
    this.details = err.details;
  }
};
var OnceClient = class {
  baseUrl;
  defaultToken;
  provenanceTag;
  clientId;
  constructor(options) {
    this.baseUrl = (options?.baseUrl || process.env.ONCE_API_BASE_URL || "https://once.app/v1").replace(/\/+$/, "");
    this.defaultToken = options?.token || process.env.ONCE_ACCESS_TOKEN || "";
    this.provenanceTag = options?.provenanceTag || process.env.ONCE_PROVENANCE_TAG || "ZEDBUTE";
    this.clientId = options?.clientId || process.env.ONCE_CLIENT_ID || "";
  }
  async request(endpoint, options = {}) {
    const url = `${this.baseUrl}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
    const token = options.token || this.defaultToken;
    const method = (options.method || "GET").toUpperCase();
    const headers = {
      "X-Once-Provenance": this.provenanceTag,
      ...options.headers
    };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    let bodyData = void 0;
    if (options.body !== void 0) {
      if (typeof options.body === "string") {
        bodyData = options.body;
      } else if (Buffer.isBuffer(options.body)) {
        bodyData = new Uint8Array(options.body);
      } else {
        headers["Content-Type"] = "application/json";
        bodyData = JSON.stringify(options.body);
      }
    }
    const maxRetries = options.isSubmission ? 0 : 2;
    let attempt = 0;
    while (true) {
      try {
        const response = await fetch(url, {
          method,
          headers,
          body: bodyData
        });
        if (response.ok) {
          if (response.status === 204) {
            return {};
          }
          const contentType = response.headers.get("content-type") || "";
          if (contentType.includes("application/json")) {
            return await response.json();
          }
          return await response.text();
        }
        let errorData = {};
        try {
          errorData = await response.json();
        } catch {
          errorData = { message: await response.text() };
        }
        const retryAfterHeader = response.headers.get("Retry-After");
        const retryAfterSeconds = retryAfterHeader ? parseInt(retryAfterHeader, 10) : errorData.retryAfterSeconds;
        const apiError = new OnceApiError({
          status: response.status,
          type: errorData.type || errorData.error,
          code: errorData.code,
          message: errorData.message || errorData.error_description || `Request failed with status ${response.status}`,
          retryAfterSeconds,
          details: errorData.details
        });
        if (response.status === 502 && attempt < maxRetries) {
          attempt++;
          const delay = Math.pow(2, attempt) * 600;
          await new Promise((r) => setTimeout(r, delay));
          continue;
        }
        throw apiError;
      } catch (err) {
        if (err instanceof OnceApiError) {
          throw err;
        }
        if (attempt < maxRetries) {
          attempt++;
          const delay = Math.pow(2, attempt) * 600;
          await new Promise((r) => setTimeout(r, delay));
          continue;
        }
        throw new OnceApiError({
          status: 500,
          message: err instanceof Error ? err.message : "Network error contacting distribution service"
        });
      }
    }
  }
  // --- Discovery Endpoints ---
  async getMetadataRules() {
    return this.request("/metadata-rules");
  }
  async getDistributionStores() {
    return this.request("/distribution-stores");
  }
  async getLanguageScriptCodes(token) {
    return this.request("/language-script-codes", { token });
  }
  async getReleaseSchema(token) {
    return this.request("/release-schema", { token });
  }
  async getStatus() {
    return this.request("/status");
  }
  async getCredits(token) {
    return this.request("/me/credits", { token });
  }
  // --- Partner Authentication & Accounts ---
  async createPartnerAccount(params) {
    return this.request("/accounts", {
      method: "POST",
      body: {
        client_id: params.client_id || this.clientId,
        email: params.email,
        password: params.password,
        name: params.name,
        code_challenge: params.code_challenge,
        code_challenge_method: params.code_challenge_method || "S256"
      }
    });
  }
  async authorizePartnerAccount(params) {
    return this.request("/auth/authorize", {
      method: "POST",
      body: {
        client_id: params.client_id || this.clientId,
        email: params.email,
        password: params.password,
        code_challenge: params.code_challenge,
        code_challenge_method: params.code_challenge_method || "S256"
      }
    });
  }
  async exchangeToken(params) {
    return this.request("/auth/token", {
      method: "POST",
      body: {
        grant_type: params.grant_type || "authorization_code",
        code: params.code,
        code_verifier: params.code_verifier,
        redirect_uri: params.redirect_uri || "https://music.zedbute.com/oauth/callback",
        client_id: params.client_id || this.clientId,
        refresh_token: params.refresh_token
      }
    });
  }
  // --- Uploads ---
  async uploadFileBase64(params, token) {
    return this.request("/files", {
      method: "POST",
      body: params,
      token
    });
  }
  async importFileFromUrl(params, token) {
    return this.request("/files/from-url", {
      method: "POST",
      body: params,
      token
    });
  }
  async createChunkedUploadSession(params, token) {
    return this.request("/uploads", {
      method: "POST",
      body: params,
      token
    });
  }
  async uploadChunkRaw(params) {
    let response;
    try {
      response = await fetch(params.chunkEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Once-Provenance": this.provenanceTag,
          [params.uploadHeaderName]: params.uploadToken,
          "x-session-id": params.sessionId,
          "x-chunk-index": String(params.chunkIndex),
          "x-upload-type": params.type
        },
        body: new Uint8Array(params.chunkBuffer)
      });
    } catch (err) {
      const causeMsg = err?.cause?.message || err?.message || "Network error uploading chunk";
      throw new OnceApiError({
        status: 502,
        type: "upload_error",
        code: "chunk_upload_network_error",
        message: causeMsg
      });
    }
    if (!response.ok) {
      let errMsg = `Chunk upload failed with status ${response.status}`;
      let errData = {};
      try {
        errData = await response.json();
        errMsg = errData.message || errData.error || errMsg;
      } catch {
      }
      throw new OnceApiError({
        status: response.status,
        type: errData.type || "upload_error",
        code: errData.code || "chunk_upload_failed",
        message: errMsg
      });
    }
    return await response.json().catch(() => ({ ok: true }));
  }
  async completeChunkedUpload(params) {
    let response;
    try {
      response = await fetch(params.completeEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Once-Provenance": this.provenanceTag,
          [params.uploadHeaderName]: params.uploadToken
        },
        body: JSON.stringify({
          sessionId: params.sessionId,
          fileName: params.fileName,
          fileType: params.fileType,
          type: params.type
        })
      });
    } catch (err) {
      const causeMsg = err?.cause?.message || err?.message || "Network error completing upload";
      throw new OnceApiError({
        status: 502,
        type: "upload_error",
        code: "chunk_complete_network_error",
        message: causeMsg
      });
    }
    if (!response.ok) {
      let errMsg = `Failed to complete chunked upload (${response.status})`;
      let errData = {};
      try {
        errData = await response.json();
        errMsg = errData.message || errData.error || errMsg;
      } catch {
      }
      throw new OnceApiError({
        status: response.status,
        type: errData.type || "upload_error",
        code: errData.code || "chunk_complete_failed",
        message: errMsg
      });
    }
    return await response.json();
  }
  // --- Audio Intelligence ---
  async runAIDetection(params, token) {
    return this.request("/audio/ai-detection", {
      method: "POST",
      body: params,
      token
    });
  }
  async runACRCheck(params, token) {
    return this.request("/audio/acr-check", {
      method: "POST",
      body: params,
      token
    });
  }
  // --- Drafts & Quotes ---
  async saveDraft(params, token) {
    return this.request("/drafts", {
      method: "POST",
      body: params,
      token
    });
  }
  async getReleaseQuote(tracks, token) {
    return this.request("/releases/quote", {
      method: "POST",
      body: { tracks, token_offset: false },
      token
    });
  }
  // --- Releases Submission & Tracking ---
  async submitRelease(params, token) {
    return this.request("/releases", {
      method: "POST",
      body: params,
      token,
      isSubmission: true
      // Prevents automatic replay on network hiccups
    });
  }
  async listReleases(token) {
    return this.request("/releases", { token });
  }
  async getRelease(id, token) {
    return this.request(`/releases/${encodeURIComponent(id)}`, { token });
  }
  async getReleaseStatus(id, token) {
    return this.request(`/releases/${encodeURIComponent(id)}/status`, { token });
  }
  async getReleaseJob(id, token) {
    return this.request(`/releases/${encodeURIComponent(id)}/job`, { token });
  }
  // --- Webhooks ---
  async registerWebhook(params, token) {
    return this.request("/webhooks", {
      method: "POST",
      body: params,
      token
    });
  }
  async listWebhooks(token) {
    return this.request("/webhooks", { token });
  }
};
var onceClient = new OnceClient();

// server/once/store.ts
init_neon();
init_runtimeEnv();
import crypto4 from "node:crypto";
function createDefaultData() {
  return {
    accounts: {},
    releases: {},
    webhooks: [],
    auditLogs: [],
    settings: {
      id: "default",
      auto_distribute_default: false,
      require_admin_approval: true,
      single_upload_price_zmw: 50,
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    },
    exchangeRateCache: null,
    financialTransactions: []
  };
}
var inMemoryStore = createDefaultData();
function getNodeFsModules2() {
  if (!isNodeRuntime()) return null;
  try {
    const getBuiltin = process.getBuiltinModule;
    if (!getBuiltin) return null;
    const fsMod = getBuiltin("node:fs");
    const pathMod = getBuiltin("node:path");
    if (fsMod && pathMod && typeof fsMod.existsSync === "function") {
      return { fs: fsMod, path: pathMod };
    }
  } catch {
  }
  return null;
}
function ensureDataFile() {
  const nodeMods = getNodeFsModules2();
  if (!nodeMods) {
    return inMemoryStore;
  }
  try {
    const { fs, path } = nodeMods;
    const dataDir = path.resolve(process.cwd(), ".data");
    const dataFile = path.join(dataDir, "once_engine_data.json");
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    if (!fs.existsSync(dataFile)) {
      const defaults = createDefaultData();
      fs.writeFileSync(dataFile, JSON.stringify(defaults, null, 2), "utf8");
      inMemoryStore = defaults;
      return inMemoryStore;
    }
    const content = fs.readFileSync(dataFile, "utf8");
    const parsed = JSON.parse(content);
    inMemoryStore = {
      accounts: parsed.accounts || {},
      releases: parsed.releases || {},
      webhooks: Array.isArray(parsed.webhooks) ? parsed.webhooks : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      settings: parsed.settings || createDefaultData().settings,
      exchangeRateCache: parsed.exchangeRateCache || null,
      financialTransactions: Array.isArray(parsed.financialTransactions) ? parsed.financialTransactions : []
    };
    return inMemoryStore;
  } catch {
    return inMemoryStore;
  }
}
function persistData(data) {
  inMemoryStore = data;
  const nodeMods = getNodeFsModules2();
  if (!nodeMods) return;
  try {
    const { fs, path } = nodeMods;
    const dataDir = path.resolve(process.cwd(), ".data");
    const dataFile = path.join(dataDir, "once_engine_data.json");
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(dataFile, JSON.stringify(data, null, 2), "utf8");
  } catch {
  }
}
function mergeStoreStatuses(existing = [], incoming = []) {
  const byStoreId = /* @__PURE__ */ new Map();
  for (const s of existing) {
    if (s && typeof s.storeId === "number") {
      byStoreId.set(s.storeId, s);
    }
  }
  for (const s of incoming) {
    if (s && typeof s.storeId === "number") {
      const prev = byStoreId.get(s.storeId);
      byStoreId.set(s.storeId, { ...prev, ...s });
    }
  }
  return Array.from(byStoreId.values());
}
async function syncReleaseToDb(record) {
  const sql = getNeonSql();
  if (!sql || !isValidUuid(record.user_id) || !isValidUuid(record.id)) return;
  const metadataPayload = record.exchange_rate_snapshot ? { ...record.metadata || {}, exchangeRateSnapshot: record.exchange_rate_snapshot } : record.metadata || {};
  try {
    const releaseIdValue = record.release_id && isValidUuid(record.release_id) ? record.release_id : null;
    await sql`
      INSERT INTO public.once_distribution_releases (
        id,
        release_id,
        user_id,
        once_release_id,
        once_draft_id,
        title,
        primary_artist,
        release_type,
        upc,
        isrc,
        cover_art_url,
        audio_url,
        metadata,
        distribution_store_ids,
        store_statuses,
        artist_profiles,
        status,
        is_ai_detected,
        ai_score,
        predicted_ai_model,
        acr_matched,
        acr_best_match,
        credit_cost,
        credits_debited,
        submission_error,
        validation_errors,
        current_step,
        last_quote,
        reviewed_by,
        reviewed_at,
        review_notes,
        submitted_at,
        approved_at,
        distributed_at,
        created_at,
        updated_at
      ) VALUES (
        ${record.id}::uuid,
        ${releaseIdValue},
        ${record.user_id}::uuid,
        ${record.once_release_id || null},
        ${record.once_draft_id || null},
        ${record.title},
        ${record.primary_artist},
        ${record.release_type},
        ${record.upc || null},
        ${record.isrc || null},
        ${record.cover_art_url || null},
        ${record.audio_url || null},
        ${JSON.stringify(metadataPayload)}::jsonb,
        ${record.distribution_store_ids || []},
        ${JSON.stringify(record.store_statuses || [])}::jsonb,
        ${JSON.stringify(record.artist_profiles || [])}::jsonb,
        ${record.status},
        ${Boolean(record.is_ai_detected)},
        ${record.ai_score ?? null},
        ${record.predicted_ai_model || null},
        ${Boolean(record.acr_matched)},
        ${record.acr_best_match ? JSON.stringify(record.acr_best_match) : null}::jsonb,
        ${record.credit_cost || 1},
        ${record.credits_debited || 0},
        ${record.submission_error || null},
        ${JSON.stringify(record.validation_errors || [])}::jsonb,
        ${record.current_step || 1},
        ${record.last_quote ? JSON.stringify(record.last_quote) : null}::jsonb,
        ${record.reviewed_by || null},
        ${record.reviewed_at || null},
        ${record.review_notes || null},
        ${record.submitted_at || null},
        ${record.approved_at || null},
        ${record.distributed_at || null},
        ${record.created_at},
        ${record.updated_at}
      )
      ON CONFLICT (id) DO UPDATE SET
        release_id = EXCLUDED.release_id,
        once_release_id = EXCLUDED.once_release_id,
        once_draft_id = EXCLUDED.once_draft_id,
        title = EXCLUDED.title,
        primary_artist = EXCLUDED.primary_artist,
        release_type = EXCLUDED.release_type,
        upc = EXCLUDED.upc,
        isrc = EXCLUDED.isrc,
        cover_art_url = EXCLUDED.cover_art_url,
        audio_url = EXCLUDED.audio_url,
        metadata = EXCLUDED.metadata,
        distribution_store_ids = EXCLUDED.distribution_store_ids,
        store_statuses = EXCLUDED.store_statuses,
        artist_profiles = EXCLUDED.artist_profiles,
        status = EXCLUDED.status,
        is_ai_detected = EXCLUDED.is_ai_detected,
        ai_score = EXCLUDED.ai_score,
        predicted_ai_model = EXCLUDED.predicted_ai_model,
        acr_matched = EXCLUDED.acr_matched,
        acr_best_match = EXCLUDED.acr_best_match,
        credit_cost = EXCLUDED.credit_cost,
        credits_debited = EXCLUDED.credits_debited,
        submission_error = EXCLUDED.submission_error,
        validation_errors = EXCLUDED.validation_errors,
        current_step = EXCLUDED.current_step,
        last_quote = EXCLUDED.last_quote,
        reviewed_by = EXCLUDED.reviewed_by,
        reviewed_at = EXCLUDED.reviewed_at,
        review_notes = EXCLUDED.review_notes,
        submitted_at = EXCLUDED.submitted_at,
        approved_at = EXCLUDED.approved_at,
        distributed_at = EXCLUDED.distributed_at,
        updated_at = EXCLUDED.updated_at
    `;
  } catch (err) {
    console.warn("[ONCE Store] Neon release sync notice:", err instanceof Error ? err.message : String(err));
  }
}
var onceStore = {
  // --- Accounts ---
  saveAccount(userId, data) {
    const store = ensureDataFile();
    const existing = store.accounts[userId];
    const now = (/* @__PURE__ */ new Date()).toISOString();
    store.accounts[userId] = {
      id: existing?.id || crypto4.randomUUID(),
      userId,
      onceAccountId: data.onceAccountId || existing?.onceAccountId,
      encryptedAccessToken: data.encryptedAccessToken || existing?.encryptedAccessToken,
      encryptedRefreshToken: data.encryptedRefreshToken || existing?.encryptedRefreshToken,
      tokenExpiresAt: data.tokenExpiresAt || existing?.tokenExpiresAt,
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };
    persistData(store);
    return store.accounts[userId];
  },
  getAccount(userId) {
    const store = ensureDataFile();
    return store.accounts[userId] || null;
  },
  // --- Releases ---
  createRelease(record) {
    const store = ensureDataFile();
    const id = record.id || crypto4.randomUUID();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const newRelease = {
      id,
      release_id: record.release_id,
      user_id: record.userId,
      once_release_id: record.once_release_id,
      once_draft_id: record.once_draft_id,
      title: record.title,
      primary_artist: record.primaryArtist,
      release_type: record.release_type || "single",
      upc: record.upc,
      isrc: record.isrc,
      cover_art_url: record.cover_art_url,
      audio_url: record.audio_url,
      metadata: record.metadata || {},
      distribution_store_ids: record.distribution_store_ids || [1, 9, 13, 319],
      store_statuses: record.store_statuses || [],
      artist_profiles: record.artist_profiles || [],
      status: record.status || "draft",
      is_ai_detected: record.is_ai_detected || false,
      ai_score: record.ai_score,
      predicted_ai_model: record.predicted_ai_model,
      acr_matched: record.acr_matched || false,
      acr_best_match: record.acr_best_match,
      credit_cost: record.credit_cost || 1,
      credits_debited: record.credits_debited || 0,
      submission_error: record.submission_error,
      validation_errors: record.validation_errors || [],
      current_step: record.current_step || 1,
      last_quote: record.last_quote ?? null,
      exchange_rate_snapshot: record.exchange_rate_snapshot ?? null,
      amount_zmw: record.amount_zmw,
      processing_fee_zmw: record.processing_fee_zmw,
      reviewed_by: record.reviewed_by,
      reviewed_at: record.reviewed_at,
      review_notes: record.review_notes,
      submitted_at: record.submitted_at,
      approved_at: record.approved_at,
      distributed_at: record.distributed_at,
      created_at: record.created_at || now,
      updated_at: now
    };
    store.releases[id] = newRelease;
    persistData(store);
    void syncReleaseToDb(newRelease);
    return newRelease;
  },
  updateRelease(id, updates) {
    const store = ensureDataFile();
    const existing = store.releases[id];
    if (!existing) return null;
    const updated = {
      ...existing,
      ...updates,
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    };
    store.releases[id] = updated;
    persistData(store);
    void syncReleaseToDb(updated);
    return updated;
  },
  updateReleaseByOnceId(onceReleaseId, updates) {
    const store = ensureDataFile();
    const release = Object.values(store.releases).find((r) => r.once_release_id === onceReleaseId);
    if (!release) return null;
    return this.updateRelease(release.id, updates);
  },
  getRelease(id) {
    const store = ensureDataFile();
    return store.releases[id] || null;
  },
  getReleaseByOnceId(onceReleaseId) {
    const store = ensureDataFile();
    return Object.values(store.releases).find((r) => r.once_release_id === onceReleaseId) || null;
  },
  listReleases(userId) {
    const store = ensureDataFile();
    let list = Object.values(store.releases);
    if (userId) {
      list = list.filter((r) => r.user_id === userId);
    }
    return list.sort((a, b) => new Date(b.updated_at || b.created_at).getTime() - new Date(a.updated_at || a.created_at).getTime());
  },
  listDrafts(userId) {
    return this.listReleases(userId).filter(
      (r) => ["draft", "pending_submission", "failed", "rejected"].includes(r.status)
    );
  },
  deleteDraft(id, userId) {
    const store = ensureDataFile();
    const existing = store.releases[id];
    if (!existing || existing.user_id !== userId) return false;
    if (!["draft", "pending_submission"].includes(existing.status)) return false;
    delete store.releases[id];
    persistData(store);
    const sql = getNeonSql();
    if (sql && isValidUuid(id) && isValidUuid(userId)) {
      void sql`
        DELETE FROM public.once_distribution_releases
        WHERE id = ${id}::uuid AND user_id = ${userId}::uuid
      `.catch(() => {
      });
    }
    return true;
  },
  // --- Audit Logs ---
  logAudit(entry) {
    const store = ensureDataFile();
    const record = {
      id: crypto4.randomUUID(),
      actor_user_id: entry.actor_user_id || null,
      actor_email: entry.actor_email || null,
      actor_role: entry.actor_role || "artist",
      action: entry.action,
      release_id: entry.release_id || null,
      once_release_id: entry.once_release_id || null,
      status: entry.status || "info",
      summary: entry.summary,
      details: entry.details || {},
      error_message: entry.error_message || null,
      created_at: (/* @__PURE__ */ new Date()).toISOString()
    };
    store.auditLogs.unshift(record);
    if (store.auditLogs.length > 1e3) {
      store.auditLogs = store.auditLogs.slice(0, 1e3);
    }
    persistData(store);
    const sql = getNeonSql();
    if (sql) {
      const actorUuid = isValidUuid(record.actor_user_id) ? record.actor_user_id : null;
      const releaseUuid = isValidUuid(record.release_id) ? record.release_id : null;
      void sql`
        INSERT INTO public.once_audit_logs (
          id,
          actor_user_id,
          actor_email,
          actor_role,
          action,
          release_id,
          once_release_id,
          status,
          summary,
          details,
          error_message,
          created_at
        ) VALUES (
          ${record.id}::uuid,
          ${actorUuid},
          ${record.actor_email},
          ${record.actor_role},
          ${record.action},
          ${releaseUuid},
          ${record.once_release_id},
          ${record.status},
          ${record.summary},
          ${JSON.stringify(record.details || {})}::jsonb,
          ${record.error_message},
          ${record.created_at}
        )
      `.catch(() => {
      });
    }
    return record;
  },
  listAuditLogs(filters) {
    const store = ensureDataFile();
    let logs = store.auditLogs || [];
    if (filters?.action && filters.action !== "all") {
      logs = logs.filter((l) => l.action === filters.action);
    }
    if (filters?.status && filters.status !== "all") {
      logs = logs.filter((l) => l.status === filters.status);
    }
    if (filters?.releaseId) {
      logs = logs.filter((l) => l.release_id === filters.releaseId || l.once_release_id === filters.releaseId);
    }
    if (filters?.actorUserId) {
      logs = logs.filter((l) => l.actor_user_id === filters.actorUserId);
    }
    return logs.slice(0, filters?.limit || 150);
  },
  // --- Webhooks ---
  hasProcessedWebhookEvent(dedupeKey) {
    if (!dedupeKey) return false;
    const store = ensureDataFile();
    return store.webhooks.some((w) => w.dedupeKey === dedupeKey && w.processed);
  },
  logWebhookEvent(event) {
    const store = ensureDataFile();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const item = {
      id: crypto4.randomUUID(),
      eventType: event.eventType,
      onceReleaseId: event.onceReleaseId,
      dedupeKey: event.dedupeKey,
      occurredAt: event.occurredAt,
      processedAt: event.processedAt || (event.processed ? now : void 0),
      signatureVerified: event.signatureVerified ?? false,
      payload: event.payload,
      processed: event.processed ?? true,
      errorMessage: event.errorMessage,
      createdAt: now
    };
    store.webhooks.unshift(item);
    if (store.webhooks.length > 500) {
      store.webhooks = store.webhooks.slice(0, 500);
    }
    persistData(store);
    return item;
  },
  listWebhookEvents(limit = 50) {
    const store = ensureDataFile();
    return store.webhooks.slice(0, limit);
  },
  // --- Settings ---
  getSettings() {
    const store = ensureDataFile();
    return store.settings;
  },
  updateSettings(updates) {
    const store = ensureDataFile();
    store.settings = {
      ...store.settings,
      ...updates,
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    };
    persistData(store);
    return store.settings;
  },
  // --- Exchange Rate Cache & Financial Ledger ---
  getExchangeRateCache() {
    const store = ensureDataFile();
    return store.exchangeRateCache || null;
  },
  setExchangeRateCache(snapshot) {
    const store = ensureDataFile();
    store.exchangeRateCache = snapshot;
    store.settings = {
      ...store.settings,
      cached_zmw_to_usd_rate: snapshot.zmwToUsdRate,
      cached_usd_to_zmw_rate: snapshot.usdToZmwRate,
      exchange_rate_date: snapshot.rateDate,
      exchange_rate_source: snapshot.source,
      exchange_rate_updated_at: snapshot.fetchedAt,
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    };
    persistData(store);
    return snapshot;
  },
  listFinancialTransactions(limit = 500) {
    const store = ensureDataFile();
    return [...store.financialTransactions || []].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, limit);
  },
  upsertFinancialTransaction(tx) {
    const store = ensureDataFile();
    const list = store.financialTransactions || [];
    const releaseTypes = /* @__PURE__ */ new Set(["release", "single", "ep", "album"]);
    const existingIdx = list.findIndex(
      (item) => item.transaction_id === tx.transaction_id || tx.release_id && item.release_id === tx.release_id && (item.payment_type === tx.payment_type || releaseTypes.has(item.payment_type) && releaseTypes.has(tx.payment_type))
    );
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (existingIdx >= 0) {
      const existing = list[existingIdx];
      const preservedRate = existing.zmw_to_usd_rate !== null ? existing : null;
      const updated = {
        ...existing,
        ...tx,
        id: existing.id,
        transaction_id: existing.transaction_id,
        payment_status: existing.payment_status === "verified" ? "verified" : tx.payment_status,
        zmw_to_usd_rate: preservedRate ? preservedRate.zmw_to_usd_rate : tx.zmw_to_usd_rate,
        usd_to_zmw_rate: preservedRate ? preservedRate.usd_to_zmw_rate : tx.usd_to_zmw_rate,
        exchange_rate_date: preservedRate ? preservedRate.exchange_rate_date : tx.exchange_rate_date,
        exchange_rate_fetched_at: preservedRate ? preservedRate.exchange_rate_fetched_at : tx.exchange_rate_fetched_at,
        exchange_rate_source: preservedRate ? preservedRate.exchange_rate_source : tx.exchange_rate_source,
        exchange_rate_is_stale: preservedRate ? preservedRate.exchange_rate_is_stale : tx.exchange_rate_is_stale,
        amount_usd: preservedRate ? preservedRate.amount_usd : tx.amount_usd,
        processing_fee_usd: preservedRate ? preservedRate.processing_fee_usd : tx.processing_fee_usd,
        once_expense_usd: Math.max(existing.once_expense_usd || 0, tx.once_expense_usd || 0),
        once_release_id: tx.once_release_id || existing.once_release_id,
        title: tx.title || existing.title,
        created_at: existing.created_at,
        updated_at: now
      };
      if (updated.zmw_to_usd_rate && updated.zmw_to_usd_rate > 0) {
        const rate = updated.zmw_to_usd_rate;
        const onceUsd = updated.once_expense_usd || 0;
        const onceZmw = Math.round(onceUsd / rate * 100) / 100;
        updated.once_expense_zmw = onceZmw;
        updated.net_profit_zmw = Math.round((updated.amount_zmw - updated.processing_fee_zmw - onceZmw) * 100) / 100;
        updated.net_profit_usd = updated.amount_usd !== null && updated.processing_fee_usd !== null ? Math.round((updated.amount_usd - updated.processing_fee_usd - onceUsd) * 100) / 100 : null;
      }
      list[existingIdx] = updated;
      store.financialTransactions = list;
      persistData(store);
      return updated;
    }
    const created = {
      ...tx,
      id: tx.id || crypto4.randomUUID(),
      created_at: tx.created_at || now,
      updated_at: now
    };
    list.unshift(created);
    if (list.length > 2e3) {
      store.financialTransactions = list.slice(0, 2e3);
    } else {
      store.financialTransactions = list;
    }
    persistData(store);
    return created;
  },
  // --- Metrics ---
  getMetrics() {
    const store = ensureDataFile();
    const releases = Object.values(store.releases);
    let totalSubmitted = 0;
    let processing = 0;
    let approved = 0;
    let live = 0;
    let failed = 0;
    let drafts = 0;
    let totalCreditsSpent = 0;
    let humanSongs = 0;
    let aiSongs = 0;
    for (const r of releases) {
      if (r.status === "draft") drafts++;
      else totalSubmitted++;
      if (["pending_submission", "processing", "under_review", "queued"].includes(r.status)) processing++;
      if (["approved", "delivered"].includes(r.status)) approved++;
      if (["distributed", "live"].includes(r.status)) live++;
      if (["failed", "rejected"].includes(r.status)) failed++;
      totalCreditsSpent += r.credits_debited || 0;
      if (r.is_ai_detected) aiSongs++;
      else humanSongs++;
    }
    return {
      totalReleases: releases.length,
      drafts,
      totalSubmitted,
      processing,
      approved,
      live,
      failed,
      totalCreditsSpent,
      humanSongs,
      aiSongs,
      recentActivity: releases.slice(0, 10)
    };
  }
};

// server/once/crypto.ts
init_runtimeEnv();
import crypto5 from "node:crypto";
function generateCodeVerifier() {
  return crypto5.randomBytes(48).toString("base64url");
}
function generateCodeChallenge(verifier) {
  return crypto5.createHash("sha256").update(verifier).digest("base64url");
}
function getEncryptionKey() {
  const rawSecret = getEnvVar("ONCE_TOKEN_ENCRYPTION_KEY") || getEnvVar("STRIPE_SECRET_KEY") || "zedbute-once-partner-token-key-2026";
  return crypto5.createHash("sha256").update(rawSecret).digest();
}
function encryptToken(token) {
  if (!token) return "";
  const iv = crypto5.randomBytes(12);
  const cipher = crypto5.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  let encrypted = cipher.update(token, "utf8", "base64");
  encrypted += cipher.final("base64");
  const authTag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted}`;
}
function decryptToken(encryptedPayload) {
  if (!encryptedPayload) return "";
  try {
    const parts = encryptedPayload.split(":");
    if (parts.length !== 3) return "";
    const [ivHex, authTagHex, encryptedData] = parts;
    const iv = Buffer.from(ivHex, "hex");
    const authTag = Buffer.from(authTagHex, "hex");
    const decipher = crypto5.createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedData, "base64", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  } catch (err) {
    console.error("[ONCE Crypto] Failed to decrypt token:", err);
    return "";
  }
}
function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  if (!signatureHeader || typeof signatureHeader !== "string" || !secret) {
    return false;
  }
  const bodyBuffer = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
  if (!Buffer.isBuffer(bodyBuffer) || bodyBuffer.length === 0) {
    return false;
  }
  const expectedPrefix = "sha256=";
  if (!signatureHeader.startsWith(expectedPrefix)) {
    return false;
  }
  const signatureHex = signatureHeader.slice(expectedPrefix.length).trim();
  if (!/^[0-9a-f]{64}$/i.test(signatureHex)) {
    return false;
  }
  const calculatedHex = crypto5.createHmac("sha256", secret).update(bodyBuffer).digest("hex");
  const sigBuf = Buffer.from(signatureHex, "hex");
  const calcBuf = Buffer.from(calculatedHex, "hex");
  if (sigBuf.length !== calcBuf.length) {
    return false;
  }
  return crypto5.timingSafeEqual(sigBuf, calcBuf);
}
function computePayloadDigest(rawBody) {
  const buf = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
  return crypto5.createHash("sha256").update(buf).digest("hex");
}

// server/once/webhook.ts
init_runtimeEnv();

// server/once/neonDb.ts
init_neon();
async function checkDbWebhookDuplicate(dedupeKey) {
  const sql = getNeonSql();
  if (!sql || !dedupeKey) return false;
  try {
    const rows = await sql`
      SELECT id
      FROM public.once_webhook_events
      WHERE dedupe_key = ${dedupeKey}
        AND processed = TRUE
      LIMIT 1
    `;
    return rows.length > 0;
  } catch (err) {
    console.warn("[ONCE Neon] Duplicate check query error:", err instanceof Error ? err.message : String(err));
    return false;
  }
}
async function recordDbWebhookEvent(params) {
  const sql = getNeonSql();
  if (!sql) return { duplicateConflict: false };
  try {
    const processedAt = params.processedAt ?? (params.processed ? (/* @__PURE__ */ new Date()).toISOString() : null);
    await sql`
      INSERT INTO public.once_webhook_events (
        event_type,
        once_release_id,
        dedupe_key,
        occurred_at,
        processed_at,
        signature_verified,
        payload,
        processed,
        error_message
      ) VALUES (
        ${params.eventType},
        ${params.onceReleaseId ?? null},
        ${params.dedupeKey ?? null},
        ${params.occurredAt ?? null},
        ${processedAt},
        ${params.signatureVerified},
        ${JSON.stringify(params.payload || {})}::jsonb,
        ${params.processed},
        ${params.errorMessage ?? null}
      )
    `;
    return { duplicateConflict: false };
  } catch (err) {
    if (err?.code === "23505") {
      return { duplicateConflict: true };
    }
    console.warn("[ONCE Neon] Exception inserting webhook event:", err?.message || err);
    return { duplicateConflict: false };
  }
}
function mapOnceStatusToZedbuteStatus(onceStatus) {
  const normalized = (onceStatus || "").toLowerCase();
  switch (normalized) {
    case "live":
      return "live";
    case "distributed":
      return "distributed";
    case "delivered":
      return "delivered";
    case "approved":
      return "approved";
    case "processing":
    case "queued":
      return "processing";
    case "under_review":
      return "under_review";
    case "rejected":
    case "failed":
      return "rejected";
    case "taken_down":
      return "taken_down";
    default:
      return normalized || "processing";
  }
}
async function syncReleaseWebhookUpdateToDb(params) {
  const sql = getNeonSql();
  if (!sql) return { found: false };
  try {
    const existingRows = await sql`
      SELECT
        id,
        release_id,
        user_id,
        title,
        status,
        store_statuses,
        artist_profiles,
        metadata,
        upc,
        isrc,
        approved_at,
        distributed_at
      FROM public.once_distribution_releases
      WHERE once_release_id = ${params.onceReleaseId}
      LIMIT 1
    `;
    if (existingRows.length === 0) {
      return { found: false };
    }
    const existing = existingRows[0];
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const eventTime = params.occurredAt || now;
    const mergedStores = Array.isArray(params.storeStatuses) ? mergeStoreStatuses(existing.store_statuses || [], params.storeStatuses) : existing.store_statuses || [];
    const nextStatus = params.eventType === "release.approved" ? params.status || "approved" : params.status || String(existing.status || "processing");
    const existingMetadata = existing.metadata || {};
    const updatedMetadata = params.tracks ? { ...existingMetadata, approvedTracks: params.tracks } : existingMetadata;
    const nextProfiles = Array.isArray(params.artistProfiles) && params.artistProfiles.length > 0 ? params.artistProfiles : existing.artist_profiles || [];
    const nextUpc = params.upc || existing.upc || null;
    const nextIsrc = params.tracks?.[0]?.isrc || existing.isrc || null;
    const nextApprovedAt = params.eventType === "release.approved" || nextStatus === "approved" && !existing.approved_at ? eventTime : existing.approved_at || null;
    const nextDistributedAt = (nextStatus === "distributed" || nextStatus === "live") && !existing.distributed_at ? eventTime : existing.distributed_at || null;
    await sql`
      UPDATE public.once_distribution_releases
      SET
        status = ${nextStatus},
        store_statuses = ${JSON.stringify(mergedStores)}::jsonb,
        artist_profiles = ${JSON.stringify(nextProfiles)}::jsonb,
        metadata = ${JSON.stringify(updatedMetadata)}::jsonb,
        upc = ${nextUpc},
        isrc = ${nextIsrc},
        approved_at = ${nextApprovedAt},
        distributed_at = ${nextDistributedAt},
        updated_at = ${now}
      WHERE id = ${String(existing.id)}::uuid
    `;
    if (existing.release_id && isValidUuid(String(existing.release_id))) {
      const zedbuteStatus = mapOnceStatusToZedbuteStatus(nextStatus);
      const isLiveOrDone = ["approved", "delivered", "distributed", "live"].includes(zedbuteStatus);
      await sql`
        UPDATE public.music_releases
        SET
          status = ${zedbuteStatus},
          upload_progress = CASE WHEN ${isLiveOrDone} THEN 100 ELSE upload_progress END,
          updated_at = ${now}
        WHERE id = ${String(existing.release_id)}::uuid
      `;
    }
    if (existing.user_id && nextStatus && nextStatus !== existing.status) {
      try {
        await notifyReleaseStatusChange({
          userId: String(existing.user_id),
          releaseId: existing.release_id ? String(existing.release_id) : String(existing.id),
          releaseTitle: String(existing.title || "Music Release"),
          status: nextStatus
        });
      } catch (notifErr) {
        console.warn("[ONCE Neon] Failed to dispatch artist notification:", notifErr);
      }
    }
    return { found: true, releaseId: existing.release_id ? String(existing.release_id) : null };
  } catch (err) {
    console.error("[ONCE Neon] Exception updating release from webhook:", err);
    throw err;
  }
}

// server/once/webhook.ts
var SUPPORTED_EVENTS = /* @__PURE__ */ new Set(["release.status_changed", "release.approved"]);
var inFlightDedupeKeys = /* @__PURE__ */ new Set();
function getSingleHeader(headers, name) {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() !== target) continue;
    if (typeof v === "string") return v;
    if (Array.isArray(v) && v.length === 1 && typeof v[0] === "string") return v[0];
  }
  return void 0;
}
async function processOnceWebhook(params, env) {
  const webhookSecret = getEnvVar("ONCE_WEBHOOK_SECRET", env);
  if (!webhookSecret) {
    console.error("[ONCE Webhook] ONCE_WEBHOOK_SECRET is not configured; rejecting request.");
    return {
      status: 503,
      body: { error: "Webhook endpoint is not configured with a signing secret" }
    };
  }
  const { rawBody, parsedBody, headers } = params;
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
    return { status: 400, body: { error: "Missing raw request body" } };
  }
  const signatureHeader = getSingleHeader(headers, "x-once-signature");
  const eventHeader = getSingleHeader(headers, "x-once-event");
  const deliveryIdHeader = getSingleHeader(headers, "x-once-delivery-id");
  const isValidSignature = verifyWebhookSignature(rawBody, signatureHeader, webhookSecret);
  if (!isValidSignature) {
    const bodyObj = parsedBody && typeof parsedBody === "object" ? parsedBody : {};
    const safeEvent = eventHeader || (typeof bodyObj.event === "string" ? bodyObj.event : "unknown");
    const safeReleaseId = typeof bodyObj.releaseId === "string" ? bodyObj.releaseId : void 0;
    console.warn(`[ONCE Webhook] Rejected unverified payload (event=${safeEvent}, releaseId=${safeReleaseId ?? "n/a"})`);
    const rejectedPayloadSummary = { rejectedReason: "invalid_signature" };
    onceStore.logWebhookEvent({
      eventType: safeEvent,
      onceReleaseId: safeReleaseId,
      signatureVerified: false,
      payload: rejectedPayloadSummary,
      processed: false,
      errorMessage: "Invalid or missing x-once-signature"
    });
    await recordDbWebhookEvent({
      eventType: safeEvent,
      onceReleaseId: safeReleaseId,
      signatureVerified: false,
      payload: rejectedPayloadSummary,
      processed: false,
      errorMessage: "Invalid or missing x-once-signature"
    });
    return { status: 401, body: { error: "Invalid webhook signature" } };
  }
  const payload = parsedBody;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { status: 400, body: { error: "Invalid JSON webhook payload" } };
  }
  const eventType = eventHeader || payload.event;
  if (!eventType || typeof eventType !== "string") {
    return { status: 400, body: { error: "Missing webhook event type" } };
  }
  if (!SUPPORTED_EVENTS.has(eventType)) {
    onceStore.logWebhookEvent({
      eventType,
      onceReleaseId: typeof payload.releaseId === "string" ? payload.releaseId : void 0,
      occurredAt: typeof payload.occurredAt === "string" ? payload.occurredAt : void 0,
      signatureVerified: true,
      payload,
      processed: true,
      errorMessage: "Ignored unsupported event type"
    });
    return { status: 200, body: { received: true, ignored: true, event: eventType } };
  }
  if (!payload.releaseId || typeof payload.releaseId !== "string") {
    return { status: 400, body: { error: "Missing releaseId in webhook payload" } };
  }
  const payloadDigest = computePayloadDigest(rawBody);
  const dedupeKey = deliveryIdHeader ? `${deliveryIdHeader}:${payloadDigest}` : payloadDigest;
  if (inFlightDedupeKeys.has(dedupeKey)) {
    return { status: 200, body: { received: true, duplicate: true, inFlight: true } };
  }
  const alreadyProcessedLocal = onceStore.hasProcessedWebhookEvent(dedupeKey);
  const alreadyProcessedDb = alreadyProcessedLocal ? true : await checkDbWebhookDuplicate(dedupeKey);
  if (alreadyProcessedLocal || alreadyProcessedDb) {
    return {
      status: 200,
      body: {
        received: true,
        duplicate: true,
        onceReleaseId: payload.releaseId
      }
    };
  }
  inFlightDedupeKeys.add(dedupeKey);
  try {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const occurredAt = typeof payload.occurredAt === "string" && !Number.isNaN(Date.parse(payload.occurredAt)) ? payload.occurredAt : now;
    const localRelease = onceStore.getReleaseByOnceId(payload.releaseId);
    let localMatched = false;
    if (localRelease) {
      localMatched = true;
      const updates = {};
      if (typeof payload.status === "string" && payload.status.length > 0) {
        updates.status = payload.status;
      }
      if (Array.isArray(payload.storeStatuses)) {
        updates.store_statuses = mergeStoreStatuses(
          localRelease.store_statuses || [],
          payload.storeStatuses
        );
      }
      if (Array.isArray(payload.artistProfiles) && payload.artistProfiles.length > 0) {
        updates.artist_profiles = payload.artistProfiles;
      }
      if (typeof payload.upc === "string" && payload.upc.length > 0) {
        updates.upc = payload.upc;
      }
      if (Array.isArray(payload.tracks)) {
        if (payload.tracks[0]?.isrc) {
          updates.isrc = payload.tracks[0].isrc;
        }
        updates.metadata = {
          ...localRelease.metadata || {},
          approvedTracks: payload.tracks
        };
      }
      if (eventType === "release.approved") {
        updates.status = typeof payload.status === "string" && payload.status ? payload.status : "approved";
        updates.approved_at = occurredAt;
      }
      if (updates.status === "distributed" || updates.status === "live") {
        updates.distributed_at = occurredAt;
      } else if (updates.status === "approved" && !localRelease.approved_at) {
        updates.approved_at = occurredAt;
      }
      onceStore.updateRelease(localRelease.id, updates);
    }
    const dbSyncResult = await syncReleaseWebhookUpdateToDb({
      onceReleaseId: payload.releaseId,
      eventType,
      status: typeof payload.status === "string" ? payload.status : void 0,
      storeStatuses: Array.isArray(payload.storeStatuses) ? payload.storeStatuses : void 0,
      artistProfiles: Array.isArray(payload.artistProfiles) ? payload.artistProfiles : void 0,
      upc: typeof payload.upc === "string" ? payload.upc : void 0,
      tracks: Array.isArray(payload.tracks) ? payload.tracks : void 0,
      occurredAt
    });
    const processedAt = (/* @__PURE__ */ new Date()).toISOString();
    const dbEventResult = await recordDbWebhookEvent({
      eventType,
      onceReleaseId: payload.releaseId,
      dedupeKey,
      occurredAt,
      processedAt,
      signatureVerified: true,
      payload,
      processed: true
    });
    if (dbEventResult.duplicateConflict) {
      return {
        status: 200,
        body: {
          received: true,
          duplicate: true,
          onceReleaseId: payload.releaseId
        }
      };
    }
    onceStore.logWebhookEvent({
      eventType,
      onceReleaseId: payload.releaseId,
      dedupeKey,
      occurredAt,
      processedAt,
      signatureVerified: true,
      payload,
      processed: true
    });
    return {
      status: 200,
      body: {
        received: true,
        event: eventType,
        onceReleaseId: payload.releaseId,
        matched: localMatched || dbSyncResult.found,
        processedAt
      }
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal processing error";
    console.error("[ONCE Webhook] Error processing verified webhook:", message);
    onceStore.logWebhookEvent({
      eventType,
      onceReleaseId: payload.releaseId,
      dedupeKey,
      occurredAt: typeof payload.occurredAt === "string" ? payload.occurredAt : void 0,
      signatureVerified: true,
      payload,
      processed: false,
      errorMessage: message
    });
    return { status: 500, body: { error: "Failed to process webhook notification" } };
  } finally {
    inFlightDedupeKeys.delete(dedupeKey);
  }
}

// server/once/auth.ts
init_neon();
init_runtimeEnv();
async function authenticateRequest(req) {
  return authenticateBearerToken(
    typeof req.headers.authorization === "string" ? req.headers.authorization : void 0
  );
}
async function requireAuthenticatedUser(req, res) {
  const result = await authenticateRequest(req);
  if ("error" in result) {
    res.status(result.status).json({ error: result.error });
    return null;
  }
  return result.user;
}
async function requireAdminUser(req, res) {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return null;
  if (!user.isAdmin) {
    res.status(403).json({ error: "Administrator access required" });
    return null;
  }
  return user;
}
async function resolveOnceTokenForUser(userId) {
  const localAccount = onceStore.getAccount(userId);
  if (localAccount?.encryptedAccessToken) {
    const decrypted = decryptToken(localAccount.encryptedAccessToken);
    if (decrypted) {
      return { token: decrypted, isDedicatedUserToken: true };
    }
  }
  const sql = getNeonSql();
  if (sql && isValidUuid(userId)) {
    try {
      const rows = await sql`
        SELECT encrypted_access_token
        FROM public.once_accounts
        WHERE user_id = ${userId}::uuid
        LIMIT 1
      `;
      const encrypted = rows[0]?.encrypted_access_token;
      if (typeof encrypted === "string" && encrypted) {
        const decrypted = decryptToken(encrypted);
        if (decrypted) {
          return { token: decrypted, isDedicatedUserToken: true };
        }
      }
    } catch {
    }
  }
  return {
    token: getEnvVar("ONCE_ACCESS_TOKEN"),
    isDedicatedUserToken: false
  };
}
function normalizeDbRelease(row) {
  return {
    id: String(row.id),
    release_id: row.release_id ? String(row.release_id) : void 0,
    user_id: String(row.user_id),
    once_release_id: row.once_release_id ? String(row.once_release_id) : void 0,
    once_draft_id: row.once_draft_id ? String(row.once_draft_id) : void 0,
    title: String(row.title || "Untitled"),
    primary_artist: String(row.primary_artist || "Unknown Artist"),
    release_type: String(row.release_type || "single"),
    upc: row.upc ? String(row.upc) : void 0,
    isrc: row.isrc ? String(row.isrc) : void 0,
    cover_art_url: row.cover_art_url ? String(row.cover_art_url) : void 0,
    audio_url: row.audio_url ? String(row.audio_url) : void 0,
    metadata: row.metadata || {},
    distribution_store_ids: Array.isArray(row.distribution_store_ids) ? row.distribution_store_ids : [],
    store_statuses: Array.isArray(row.store_statuses) ? row.store_statuses : [],
    artist_profiles: Array.isArray(row.artist_profiles) ? row.artist_profiles : [],
    status: String(row.status || "draft"),
    is_ai_detected: Boolean(row.is_ai_detected),
    ai_score: typeof row.ai_score === "number" ? row.ai_score : void 0,
    predicted_ai_model: row.predicted_ai_model ? String(row.predicted_ai_model) : void 0,
    acr_matched: Boolean(row.acr_matched),
    acr_best_match: row.acr_best_match,
    credit_cost: typeof row.credit_cost === "number" ? row.credit_cost : 1,
    credits_debited: typeof row.credits_debited === "number" ? row.credits_debited : 0,
    exchange_rate_snapshot: row.metadata?.exchangeRateSnapshot || null,
    submission_error: row.submission_error ? String(row.submission_error) : void 0,
    submitted_at: row.submitted_at ? String(row.submitted_at) : void 0,
    approved_at: row.approved_at ? String(row.approved_at) : void 0,
    distributed_at: row.distributed_at ? String(row.distributed_at) : void 0,
    created_at: String(row.created_at || (/* @__PURE__ */ new Date()).toISOString()),
    updated_at: String(row.updated_at || (/* @__PURE__ */ new Date()).toISOString())
  };
}
function deduplicateReleases(records) {
  const map = /* @__PURE__ */ new Map();
  for (const r of records) {
    const key = r.once_release_id || r.id;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, r);
    } else {
      const existingTime = Date.parse(existing.updated_at || "") || 0;
      const candidateTime = Date.parse(r.updated_at || "") || 0;
      if (candidateTime >= existingTime) {
        map.set(key, r);
      }
    }
  }
  return Array.from(map.values());
}
async function getUserOwnedReleases(authUser) {
  const localOwned = onceStore.listReleases(authUser.id);
  let dbOwned = [];
  const sql = getNeonSql();
  if (sql && isValidUuid(authUser.id)) {
    try {
      const rows = await sql`
        SELECT *
        FROM public.once_distribution_releases
        WHERE user_id = ${authUser.id}::uuid
        ORDER BY created_at DESC
      `;
      dbOwned = rows.map((row) => normalizeDbRelease(row));
    } catch {
    }
  }
  return deduplicateReleases([...localOwned, ...dbOwned]);
}
async function getVerifiedOwnedRelease(releaseIdOrOnceId, authUser) {
  const targetId = releaseIdOrOnceId.trim();
  if (!targetId) {
    return { ok: false, status: 400, error: "Release ID is required" };
  }
  const localMatch = onceStore.getRelease(targetId) || onceStore.getReleaseByOnceId(targetId);
  if (localMatch) {
    if (localMatch.user_id !== authUser.id) {
      return { ok: false, status: 403, error: "You do not have permission to view analytics for this release" };
    }
    return { ok: true, release: localMatch };
  }
  const sql = getNeonSql();
  if (!sql) {
    return { ok: false, status: 403, error: "Release not found or not owned by your account" };
  }
  try {
    let matchedRow = null;
    if (isValidUuid(targetId)) {
      const byId = await sql`
        SELECT *
        FROM public.once_distribution_releases
        WHERE id = ${targetId}::uuid OR release_id = ${targetId}::uuid
        LIMIT 1
      `;
      if (byId.length > 0) matchedRow = byId[0];
    }
    if (!matchedRow) {
      const byOnceId = await sql`
        SELECT *
        FROM public.once_distribution_releases
        WHERE once_release_id = ${targetId}
        LIMIT 1
      `;
      if (byOnceId.length > 0) matchedRow = byOnceId[0];
    }
    if (!matchedRow) {
      return { ok: false, status: 403, error: "Release not found or not owned by your account" };
    }
    const normalized = normalizeDbRelease(matchedRow);
    if (normalized.user_id !== authUser.id) {
      return { ok: false, status: 403, error: "You do not have permission to view analytics for this release" };
    }
    return { ok: true, release: normalized };
  } catch {
    return { ok: false, status: 403, error: "Release access verification failed" };
  }
}
async function getAllManagedReleases(authUser) {
  if (!authUser.isAdmin) {
    return [];
  }
  const localAll = onceStore.listReleases();
  let dbAll = [];
  const sql = getNeonSql();
  if (sql) {
    try {
      const rows = await sql`
        SELECT *
        FROM public.once_distribution_releases
        ORDER BY created_at DESC
      `;
      dbAll = rows.map((row) => normalizeDbRelease(row));
    } catch {
    }
  }
  return deduplicateReleases([...localAll, ...dbAll]);
}

// server/once/routes.ts
init_neon();

// server/r2.ts
init_runtimeEnv();
import crypto6 from "node:crypto";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
var ALLOWED_R2_FOLDERS = [
  "cover-art",
  "audio-files",
  "verification-screenshots"
];
var IMAGE_MIME_EXT = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/tiff": "tiff",
  "image/tif": "tiff"
};
var AUDIO_MIME_EXT = {
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/vnd.wave": "wav",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/aiff": "aiff",
  "audio/x-aiff": "aiff",
  "video/mp4": "mp4"
};
var SCREENSHOT_MIME_EXT = {
  ...IMAGE_MIME_EXT,
  "application/pdf": "pdf"
};
var FOLDER_RULES = {
  "cover-art": {
    maxBytes: 50 * 1024 * 1024,
    // 50 MB
    allowedMimes: IMAGE_MIME_EXT,
    label: "Cover artwork (JPG, PNG, TIFF, or WebP up to 50 MB)"
  },
  "audio-files": {
    maxBytes: 250 * 1024 * 1024,
    // 250 MB
    allowedMimes: AUDIO_MIME_EXT,
    label: "Audio track (WAV, FLAC, MP3, M4A, AAC, OGG, or AIFF up to 250 MB)"
  },
  "verification-screenshots": {
    maxBytes: 15 * 1024 * 1024,
    // 15 MB
    allowedMimes: SCREENSHOT_MIME_EXT,
    label: "Verification screenshot or PDF (up to 15 MB)"
  }
};
function validateR2UploadInput(params) {
  if (!ALLOWED_R2_FOLDERS.includes(params.folder)) {
    return { ok: false, status: 400, error: "Unsupported upload folder" };
  }
  const folder = params.folder;
  const rules = FOLDER_RULES[folder];
  const normalizedMime = params.contentType.split(";")[0].trim().toLowerCase();
  if (!normalizedMime || !rules.allowedMimes[normalizedMime]) {
    return {
      ok: false,
      status: 400,
      error: `Unsupported file type (${normalizedMime || "unknown"}). Allowed: ${rules.label}`
    };
  }
  const size = Number(params.fileSizeBytes);
  if (!Number.isFinite(size) || size <= 0 || size > rules.maxBytes) {
    return {
      ok: false,
      status: 400,
      error: `File size must be between 1 byte and ${Math.round(rules.maxBytes / (1024 * 1024))} MB`
    };
  }
  return { ok: true, folder, normalizedMime, rules };
}
function extractR2AccountIdFromHost(hostOrUrl) {
  const match = hostOrUrl.match(/(?:^|:\/\/)([a-zA-Z0-9_-]+)\.(?:(?:eu|fedramp)\.)?r2\.cloudflarestorage\.com/i);
  return match ? match[1] : "";
}
function getR2Config(env) {
  const rawAccountId = getEnvVar("R2_ACCOUNT_ID", env);
  const rawEndpoint = getEnvVar("R2_ENDPOINT", env);
  let accountId = rawAccountId;
  let derivedEndpoint = "";
  if (rawAccountId && /r2\.cloudflarestorage\.com/i.test(rawAccountId)) {
    const extracted = extractR2AccountIdFromHost(rawAccountId);
    if (extracted) {
      accountId = extracted;
    }
    if (/^https?:\/\//i.test(rawAccountId)) {
      try {
        derivedEndpoint = new URL(rawAccountId).origin;
      } catch {
      }
    }
  }
  if (!accountId && rawEndpoint) {
    accountId = extractR2AccountIdFromHost(rawEndpoint);
  }
  const accessKeyId = getEnvVar("R2_ACCESS_KEY_ID", env);
  const secretAccessKey = getEnvVar("R2_SECRET_ACCESS_KEY", env);
  const bucketName = getEnvVar("R2_BUCKET_NAME", env) || getEnvVar("R2_BUCKET", env);
  const publicUrl = (getEnvVar("R2_PUBLIC_URL", env) || getEnvVar("VITE_R2_PUBLIC_URL", env) || getEnvVar("R2_PUBLIC_DEV_URL", env)).replace(/\/+$/, "");
  const missing = [];
  if (!accountId && !rawEndpoint) missing.push("R2_ACCOUNT_ID (or R2_ENDPOINT)");
  if (!accessKeyId) missing.push("R2_ACCESS_KEY_ID");
  if (!secretAccessKey) missing.push("R2_SECRET_ACCESS_KEY");
  if (!bucketName) missing.push("R2_BUCKET_NAME");
  if (!publicUrl) missing.push("R2_PUBLIC_URL");
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Cloudflare R2 storage is missing required server environment variable(s): ${missing.join(", ")}`
    };
  }
  if (accountId && !/^[a-zA-Z0-9_-]{8,64}$/.test(accountId)) {
    return { ok: false, error: "Invalid R2_ACCOUNT_ID format" };
  }
  if (accessKeyId.length === 64) {
    if (secretAccessKey.length === 32) {
      return {
        ok: false,
        error: "R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY appear to be swapped in your secrets: R2_ACCESS_KEY_ID has 64 characters (should be the 32-character Access Key ID) and R2_SECRET_ACCESS_KEY has 32 characters (should be the 64-character Secret Access Key)."
      };
    }
    return {
      ok: false,
      error: "R2_ACCESS_KEY_ID has length 64, should be 32. Paste your 32-character Cloudflare R2 Access Key ID into R2_ACCESS_KEY_ID (the 64-character value belongs in R2_SECRET_ACCESS_KEY)."
    };
  }
  let endpoint = derivedEndpoint;
  if (rawEndpoint) {
    try {
      const parsedEndpoint = new URL(rawEndpoint);
      if (parsedEndpoint.protocol !== "https:") {
        return { ok: false, error: "R2_ENDPOINT must use https://" };
      }
      endpoint = parsedEndpoint.origin;
    } catch {
      return { ok: false, error: "R2_ENDPOINT must be a valid https:// URL" };
    }
  } else if (!endpoint) {
    endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
  }
  try {
    const parsedPublic = new URL(publicUrl);
    if (parsedPublic.protocol !== "https:") {
      return { ok: false, error: "R2_PUBLIC_URL must use https://" };
    }
  } catch {
    return { ok: false, error: "R2_PUBLIC_URL must be a valid https:// URL" };
  }
  return {
    ok: true,
    config: {
      accountId: accountId || "custom",
      accessKeyId,
      secretAccessKey,
      bucketName,
      publicUrl,
      endpoint
    }
  };
}
function createR2S3Client(config2) {
  return new S3Client({
    region: "auto",
    endpoint: config2.endpoint || `https://${config2.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config2.accessKeyId,
      secretAccessKey: config2.secretAccessKey
    },
    forcePathStyle: true
  });
}
function sanitizeFileExtension(fileName, contentType, allowedMimes) {
  const mimeExt = allowedMimes[contentType.toLowerCase()];
  if (mimeExt) return mimeExt;
  const baseName = fileName.split(/[\\/]/).pop() || "";
  const dotIdx = baseName.lastIndexOf(".");
  if (dotIdx > 0) {
    const rawExt = baseName.slice(dotIdx + 1).toLowerCase().replace(/[^a-z0-9]/g, "");
    if (Object.values(allowedMimes).includes(rawExt)) {
      return rawExt;
    }
  }
  return Object.values(allowedMimes)[0] || "bin";
}
async function createR2PresignedUpload(params, env) {
  const validated = validateR2UploadInput({
    folder: params.folder,
    contentType: params.contentType,
    fileSizeBytes: params.fileSizeBytes
  });
  if (!validated.ok) {
    return validated;
  }
  const { folder, rules, normalizedMime } = validated;
  const cfgResult = getR2Config(env);
  if ("error" in cfgResult) {
    return { ok: false, status: 503, error: cfgResult.error };
  }
  const safeUserSegment = params.userId.replace(/[^a-zA-Z0-9_-]/g, "") || "user";
  const ext = sanitizeFileExtension(params.fileName, normalizedMime, rules.allowedMimes);
  const objectKey = `${folder}/${safeUserSegment}/${Date.now()}-${crypto6.randomUUID().slice(0, 8)}.${ext}`;
  const expiresInSeconds = 300;
  const client = createR2S3Client(cfgResult.config);
  const command = new PutObjectCommand({
    Bucket: cfgResult.config.bucketName,
    Key: objectKey,
    ContentType: normalizedMime
  });
  const uploadUrl = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
  const publicUrl = `${cfgResult.config.publicUrl}/${objectKey}`;
  return {
    ok: true,
    data: {
      uploadUrl,
      objectKey,
      publicUrl,
      expiresInSeconds
    }
  };
}
async function uploadBufferToR2(params, env) {
  const cfgResult = getR2Config(env);
  if (!cfgResult.ok) {
    return null;
  }
  const rules = FOLDER_RULES[params.folder];
  const normalizedMime = params.contentType.split(";")[0].trim().toLowerCase() || "application/octet-stream";
  const ext = sanitizeFileExtension(params.fileName, normalizedMime, rules.allowedMimes);
  const safeUserSegment = params.userId.replace(/[^a-zA-Z0-9_-]/g, "") || "user";
  const objectKey = `${params.folder}/${safeUserSegment}/${Date.now()}-${crypto6.randomUUID().slice(0, 8)}.${ext}`;
  const client = createR2S3Client(cfgResult.config);
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfgResult.config.bucketName,
        Key: objectKey,
        Body: params.body,
        ContentType: normalizedMime
      })
    );
  } catch (err) {
    const rawMsg = String(err?.message || err || "");
    if (/EPROTO|SSL|TLS|handshake failure|alert number 40/i.test(rawMsg)) {
      throw new Error(
        `Cloudflare R2 TLS handshake failed (${cfgResult.config.endpoint}). Verify R2_ACCOUNT_ID or R2_ENDPOINT matches your bucket's Cloudflare R2 S3 endpoint.`
      );
    }
    throw new Error(rawMsg || "Cloudflare R2 upload failed");
  }
  return {
    objectKey,
    publicUrl: `${cfgResult.config.publicUrl}/${objectKey}`
  };
}
var COVER_ART_KEY_REGEX = /^cover-art\/[a-zA-Z0-9_-]{1,128}\/[a-zA-Z0-9._-]{1,160}$/;
function isValidCoverArtObjectKey(key) {
  if (!key || key.includes("..")) return false;
  return COVER_ART_KEY_REGEX.test(key);
}
async function readR2CoverArtObject(objectKey, env) {
  if (!isValidCoverArtObjectKey(objectKey)) {
    return { ok: false, status: 400, error: "Invalid cover art key" };
  }
  const cfgResult = getR2Config(env);
  if (!cfgResult.ok) {
    return { ok: false, status: 503, error: cfgResult.error };
  }
  const client = createR2S3Client(cfgResult.config);
  try {
    const response = await client.send(
      new GetObjectCommand({
        Bucket: cfgResult.config.bucketName,
        Key: objectKey
      })
    );
    if (!response.Body) {
      return { ok: false, status: 404, error: "Cover art not found" };
    }
    const bytes = await response.Body.transformToByteArray();
    const contentType = typeof response.ContentType === "string" && response.ContentType.startsWith("image/") ? response.ContentType : "image/jpeg";
    return { ok: true, body: bytes, contentType };
  } catch (err) {
    const code = Number(err?.$metadata?.httpStatusCode || 0);
    if (code === 404 || err?.name === "NoSuchKey") {
      return { ok: false, status: 404, error: "Cover art not found" };
    }
    return { ok: false, status: 502, error: err?.message || "Failed to fetch cover art from R2" };
  }
}
var ADMIN_DOWNLOAD_KEY_REGEX = /^(cover-art|audio-files)\/[a-zA-Z0-9_-]{1,128}\/[a-zA-Z0-9._-]{1,160}$/;
function isValidAdminDownloadKey(key) {
  if (!key || key.includes("..")) return false;
  return ADMIN_DOWNLOAD_KEY_REGEX.test(key);
}
async function readR2AdminMediaObject(objectKey, env) {
  if (!isValidAdminDownloadKey(objectKey)) {
    return { ok: false, status: 400, error: "Invalid media key" };
  }
  const cfgResult = getR2Config(env);
  if (!cfgResult.ok) {
    return { ok: false, status: 503, error: cfgResult.error };
  }
  const client = createR2S3Client(cfgResult.config);
  try {
    const response = await client.send(
      new GetObjectCommand({
        Bucket: cfgResult.config.bucketName,
        Key: objectKey
      })
    );
    if (!response.Body) {
      return { ok: false, status: 404, error: "Media file not found" };
    }
    const bytes = await response.Body.transformToByteArray();
    const contentType = typeof response.ContentType === "string" && response.ContentType ? response.ContentType : "application/octet-stream";
    const fileName = objectKey.split("/").pop() || "download";
    return { ok: true, body: bytes, contentType, fileName };
  } catch (err) {
    const code = Number(err?.$metadata?.httpStatusCode || 0);
    if (code === 404 || err?.name === "NoSuchKey") {
      return { ok: false, status: 404, error: "Media file not found" };
    }
    return { ok: false, status: 502, error: err?.message || "Failed to download media file from R2" };
  }
}

// server/once/routes.ts
init_runtimeEnv();

// server/edgeRouter.ts
import { Buffer as Buffer2 } from "node:buffer";
function matchPattern(patternSegments, pathSegments) {
  if (patternSegments.length !== pathSegments.length) return null;
  const params = {};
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
function normalizePath(rawPath) {
  const clean = rawPath.split("?")[0].replace(/\/+$/, "");
  return clean || "/";
}
function toSegments(pathStr) {
  const clean = normalizePath(pathStr);
  if (clean === "/") return [];
  return clean.slice(1).split("/");
}
var EdgeRouter = class {
  routes = [];
  addRoute(method, path, handler2, fileField) {
    this.routes.push({
      method: method.toUpperCase(),
      pattern: normalizePath(path),
      segments: toSegments(path),
      fileField,
      handler: handler2
    });
  }
  get(path, handler2) {
    this.addRoute("GET", path, handler2);
  }
  post(path, handler2, options) {
    this.addRoute("POST", path, handler2, options?.fileField);
  }
  delete(path, handler2) {
    this.addRoute("DELETE", path, handler2);
  }
  findMatch(method, path) {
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
    return async (expressReq, expressRes, next) => {
      const reqPath = normalizePath(expressReq.path || expressReq.url || "/");
      const match = this.findMatch(expressReq.method || "GET", reqPath);
      if (!match) {
        return next();
      }
      const query = {};
      if (expressReq.query && typeof expressReq.query === "object") {
        for (const [k, v] of Object.entries(expressReq.query)) {
          if (typeof v === "string") query[k] = v;
        }
      }
      const apiReq = {
        method: expressReq.method,
        path: reqPath,
        headers: expressReq.headers || {},
        body: expressReq.body ?? {},
        rawBody: expressReq.rawBody,
        query,
        params: { ...expressReq.params || {}, ...match.params },
        ip: expressReq.ip,
        socket: expressReq.socket,
        file: expressReq.file
      };
      const apiRes = {
        status(code) {
          expressRes.status(code);
          return apiRes;
        },
        json(payload) {
          if (!expressRes.headersSent) {
            expressRes.json(payload);
          }
        }
      };
      try {
        await match.route.handler(apiReq, apiRes);
      } catch (err) {
        if (!expressRes.headersSent) {
          expressRes.status(err?.status || 500).json({ error: err?.message || "Internal server error" });
        }
      }
    };
  }
  /**
   * Web Fetch API handler `(request, subPath)` for Cloudflare Pages Functions.
   */
  async handleFetch(request, subPath) {
    const reqPath = normalizePath(subPath);
    const match = this.findMatch(request.method, reqPath);
    if (!match) return null;
    const url = new URL(request.url);
    const query = {};
    url.searchParams.forEach((value, key) => {
      query[key] = value;
    });
    const headers = {};
    request.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    let body = {};
    let rawBody;
    let file;
    if (!["GET", "HEAD"].includes(request.method.toUpperCase())) {
      const contentType = (request.headers.get("content-type") || "").toLowerCase();
      if (contentType.includes("multipart/form-data")) {
        const formData = await request.formData();
        const formFields = {};
        for (const [k, v] of formData.entries()) {
          if (typeof v === "string") {
            formFields[k] = v;
          } else if (match.route.fileField && k === match.route.fileField) {
            const arrBuf = await v.arrayBuffer();
            file = {
              originalname: v.name || "upload.bin",
              mimetype: v.type || "application/octet-stream",
              buffer: Buffer2.from(arrBuf),
              size: arrBuf.byteLength
            };
          }
        }
        body = formFields;
      } else {
        const arrBuf = await request.arrayBuffer();
        rawBody = Buffer2.from(arrBuf);
        if (rawBody.length > 0) {
          if (contentType.includes("application/json")) {
            try {
              body = JSON.parse(rawBody.toString("utf8"));
            } catch {
              return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
                status: 400,
                headers: { "Content-Type": "application/json" }
              });
            }
          } else if (contentType.includes("application/x-www-form-urlencoded")) {
            const sp = new URLSearchParams(rawBody.toString("utf8"));
            const parsed = {};
            sp.forEach((val, key) => {
              parsed[key] = val;
            });
            body = parsed;
          }
        }
      }
    }
    let statusCode = 200;
    let responsePayload = { ok: true };
    let sent = false;
    const apiReq = {
      method: request.method,
      path: reqPath,
      headers,
      body,
      rawBody,
      query,
      params: match.params,
      ip: request.headers.get("cf-connecting-ip") || void 0,
      file
    };
    const apiRes = {
      status(code) {
        statusCode = code;
        return apiRes;
      },
      json(payload) {
        responsePayload = payload;
        sent = true;
      }
    };
    try {
      const returned = await match.route.handler(apiReq, apiRes);
      if (!sent && returned && typeof returned === "object") {
      }
      return new Response(JSON.stringify(responsePayload), {
        status: statusCode,
        headers: { "Content-Type": "application/json" }
      });
    } catch (err) {
      return new Response(
        JSON.stringify({ error: err?.message || "Internal server error" }),
        {
          status: err?.status || 500,
          headers: { "Content-Type": "application/json" }
        }
      );
    }
  }
};

// server/once/analytics.ts
init_runtimeEnv();

// server/once/mcpClient.ts
import crypto7 from "crypto";
function sanitizeAnalyticsMessage(msg) {
  return msg.replace(/https?:\/\/(?:beta\.)?once\.app\S*/gi, "ZedBute Analytics").replace(/once\.app/gi, "ZedBute Analytics").replace(/\bONCE\s+MCP\b/gi, "analytics service").replace(/\bONCE\b/g, "ZedBute");
}
var OnceMcpError = class extends Error {
  status;
  code;
  rpcCode;
  details;
  constructor(params) {
    super(sanitizeAnalyticsMessage(params.message));
    this.name = "OnceMcpError";
    this.status = params.status;
    this.code = params.code;
    this.rpcCode = params.rpcCode;
    this.details = params.details;
  }
};
function mapErrorCodeToHttpStatus(code, rpcCode, fallback = 502) {
  if (code === "release_not_distributed") return 409;
  if (code === "invalid_params" || rpcCode === -32602) return 400;
  if (code === "forbidden" || rpcCode === 403) return 403;
  if (code === "unauthorized" || rpcCode === 401) return 401;
  if (code === "rate_limited" || rpcCode === 429) return 429;
  return fallback;
}
function parseSseJsonRpc(rawText) {
  const lines = rawText.split(/\r?\n/);
  let lastParsed = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      const parsed = JSON.parse(payload);
      if (parsed && (parsed.result !== void 0 || parsed.error !== void 0)) {
        lastParsed = parsed;
      }
    } catch {
    }
  }
  return lastParsed;
}
var OnceMcpClient = class {
  mcpUrl;
  provenanceTag;
  constructor(options) {
    this.mcpUrl = (options?.mcpUrl || process.env.ONCE_MCP_URL || "https://beta.once.app/api/mcp").trim();
    this.provenanceTag = (options?.provenanceTag || process.env.ONCE_PROVENANCE_TAG || "ZEDBUTE").trim();
  }
  async callTool(toolName, args, token) {
    if (!token) {
      throw new OnceMcpError({
        status: 401,
        code: "missing_token",
        message: "Analytics credentials are required to load streaming insights"
      });
    }
    const requestBody = {
      jsonrpc: "2.0",
      id: crypto7.randomUUID(),
      method: "tools/call",
      params: {
        name: toolName,
        arguments: args
      }
    };
    const response = await fetch(this.mcpUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "Authorization": `Bearer ${token}`,
        "X-Once-Provenance": this.provenanceTag
      },
      body: JSON.stringify(requestBody)
    });
    const contentType = response.headers.get("content-type") || "";
    const rawText = await response.text();
    let rpcPayload = null;
    if (contentType.includes("text/event-stream")) {
      rpcPayload = parseSseJsonRpc(rawText);
    } else {
      try {
        rpcPayload = JSON.parse(rawText);
      } catch {
        rpcPayload = null;
      }
    }
    if (!response.ok) {
      const rpcError = rpcPayload?.error;
      const errData = rpcError?.data && typeof rpcError.data === "object" ? rpcError.data : {};
      const code = typeof errData.error === "string" ? errData.error : void 0;
      throw new OnceMcpError({
        status: response.status,
        code,
        rpcCode: rpcError?.code,
        message: rpcError?.message || `Analytics request failed with status ${response.status}`,
        details: rpcError?.data
      });
    }
    if (!rpcPayload) {
      throw new OnceMcpError({
        status: 502,
        code: "invalid_mcp_response",
        message: "Received invalid response from analytics service"
      });
    }
    if (rpcPayload.error) {
      const errData = rpcPayload.error.data && typeof rpcPayload.error.data === "object" ? rpcPayload.error.data : {};
      const code = typeof errData.error === "string" ? errData.error : void 0;
      throw new OnceMcpError({
        status: mapErrorCodeToHttpStatus(code, rpcPayload.error.code, 502),
        code,
        rpcCode: rpcPayload.error.code,
        message: rpcPayload.error.message || "Analytics service returned an error",
        details: rpcPayload.error.data
      });
    }
    const textBlock = rpcPayload.result?.content?.find(
      (item) => item.type === "text" && typeof item.text === "string"
    )?.text;
    if (!textBlock) {
      throw new OnceMcpError({
        status: 502,
        code: "empty_tool_result",
        message: "Analytics service returned an empty response"
      });
    }
    let parsedContent;
    try {
      parsedContent = JSON.parse(textBlock);
    } catch {
      if (rpcPayload.result?.isError) {
        throw new OnceMcpError({
          status: 400,
          code: "mcp_tool_error",
          message: textBlock
        });
      }
      throw new OnceMcpError({
        status: 502,
        code: "invalid_tool_json",
        message: "Analytics service returned invalid content"
      });
    }
    if (rpcPayload.result?.isError) {
      const errObj = parsedContent && typeof parsedContent === "object" ? parsedContent : {};
      const code = typeof errObj.error === "string" ? errObj.error : void 0;
      const msg = typeof errObj.message === "string" && errObj.message || typeof errObj.error === "string" && errObj.error || "Analytics query failed";
      throw new OnceMcpError({
        status: mapErrorCodeToHttpStatus(code, void 0, 400),
        code,
        message: msg,
        details: parsedContent
      });
    }
    return parsedContent;
  }
  async getPerformanceSummary(params, token) {
    const args = {};
    if (params.fromDate) args.fromDate = params.fromDate;
    if (params.toDate) args.toDate = params.toDate;
    if (params.topReleasesLimit !== void 0) args.topReleasesLimit = params.topReleasesLimit;
    if (params.topStoresLimit !== void 0) args.topStoresLimit = params.topStoresLimit;
    return this.callTool("get_performance_summary", args, token);
  }
  async getReleasePerformance(params, token) {
    const args = {
      releaseId: params.releaseId
    };
    if (params.fromDate) args.fromDate = params.fromDate;
    if (params.toDate) args.toDate = params.toDate;
    if (params.distributorId !== void 0 && !Number.isNaN(params.distributorId)) {
      args.distributorId = params.distributorId;
    }
    if (params.includeTracks !== void 0) {
      args.includeTracks = params.includeTracks;
    }
    return this.callTool("get_release_performance", args, token);
  }
};
var onceMcpClient = new OnceMcpClient();

// server/once/analytics.ts
var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
var MS_PER_DAY = 24 * 60 * 60 * 1e3;
var PRESET_DAYS = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "12m": 365
};
var DISTRIBUTABLE_STATUSES = /* @__PURE__ */ new Set([
  "approved",
  "delivered",
  "distributed",
  "live",
  "taken_down"
]);
function formatUtcDate(date) {
  return date.toISOString().slice(0, 10);
}
function parseStrictUtcDate(dateStr) {
  if (!DATE_RE.test(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime()) || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt;
}
function addUtcDays(date, days) {
  return new Date(date.getTime() + days * MS_PER_DAY);
}
function getTwoYearBounds() {
  const now = /* @__PURE__ */ new Date();
  const maxDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const minDate = new Date(Date.UTC(now.getUTCFullYear() - 2, now.getUTCMonth(), now.getUTCDate()));
  const yesterday = addUtcDays(maxDate, -1);
  return {
    minDate,
    minDateStr: formatUtcDate(minDate),
    maxDate,
    maxDateStr: formatUtcDate(maxDate),
    yesterdayStr: formatUtcDate(yesterday)
  };
}
function validateAnalyticsDateRange(params) {
  const { minDate, minDateStr, maxDate, maxDateStr, yesterdayStr } = getTwoYearBounds();
  const rawRange = (params.range || "").trim().toLowerCase();
  const hasExplicitDates = Boolean(params.fromDate || params.toDate);
  let preset;
  if (hasExplicitDates || rawRange === "custom") {
    preset = "custom";
  } else if (rawRange === "7d" || rawRange === "30d" || rawRange === "90d" || rawRange === "12m") {
    preset = rawRange;
  } else if (!rawRange) {
    preset = "30d";
  } else {
    throw new OnceMcpError({
      status: 400,
      code: "invalid_params",
      message: "Invalid date range preset. Supported values: 7d, 30d, 90d, 12m, custom."
    });
  }
  let fromDt;
  let toDt;
  let omitDatesOnDirectSummary = false;
  if (preset !== "custom") {
    const days = PRESET_DAYS[preset];
    toDt = parseStrictUtcDate(yesterdayStr);
    fromDt = addUtcDays(toDt, -(days - 1));
    if (fromDt < minDate) {
      fromDt = minDate;
    }
    if (preset === "30d") {
      omitDatesOnDirectSummary = true;
    }
  } else {
    if (!params.fromDate || !params.toDate) {
      throw new OnceMcpError({
        status: 400,
        code: "invalid_params",
        message: "Both fromDate and toDate (YYYY-MM-DD) are required for a custom date range."
      });
    }
    const parsedFrom = parseStrictUtcDate(params.fromDate.trim());
    const parsedTo = parseStrictUtcDate(params.toDate.trim());
    if (!parsedFrom || !parsedTo) {
      throw new OnceMcpError({
        status: 400,
        code: "invalid_params",
        message: "Dates must be valid calendar days in YYYY-MM-DD format."
      });
    }
    if (parsedFrom > parsedTo) {
      throw new OnceMcpError({
        status: 400,
        code: "invalid_params",
        message: "fromDate cannot be after toDate."
      });
    }
    if (parsedFrom < minDate) {
      throw new OnceMcpError({
        status: 400,
        code: "invalid_params",
        message: `Analytics supports up to 2 years of history (earliest allowed date: ${minDateStr}).`
      });
    }
    if (parsedTo > maxDate) {
      throw new OnceMcpError({
        status: 400,
        code: "invalid_params",
        message: `toDate cannot be in the future (latest allowed date: ${maxDateStr}).`
      });
    }
    fromDt = parsedFrom;
    toDt = parsedTo;
  }
  const windowDays = Math.floor((toDt.getTime() - fromDt.getTime()) / MS_PER_DAY) + 1;
  if (windowDays > 731) {
    throw new OnceMcpError({
      status: 400,
      code: "invalid_params",
      message: "Requested date window exceeds the 2-year maximum historical limit."
    });
  }
  const prevToDt = addUtcDays(fromDt, -1);
  const prevFromDt = addUtcDays(prevToDt, -(windowDays - 1));
  const previousWindow = prevFromDt >= minDate ? { fromDate: formatUtcDate(prevFromDt), toDate: formatUtcDate(prevToDt) } : null;
  return {
    preset,
    fromDate: formatUtcDate(fromDt),
    toDate: formatUtcDate(toDt),
    minAllowedDate: minDateStr,
    maxAllowedDate: maxDateStr,
    windowDays,
    omitDatesOnDirectSummary,
    previousWindow
  };
}
function toReleaseOption(r) {
  return {
    id: r.id,
    onceReleaseId: r.once_release_id || r.id,
    title: r.title,
    primaryArtist: r.primary_artist,
    status: r.status,
    coverArtUrl: r.cover_art_url || null,
    userId: r.user_id
  };
}
function aggregateReleasePerformances(params) {
  const { items } = params;
  if (items.length === 0) {
    return {
      fromDate: params.fallbackFromDate,
      toDate: params.fallbackToDate,
      kpis: { totalStreams: 0, avgDailyStreams: 0, periodChangePct: null, topStore: null },
      metrics: [],
      topStores: [],
      topReleases: [],
      freshness: null
    };
  }
  const fromDate = items[0].current.fromDate || params.fallbackFromDate;
  const toDate = items[0].current.toDate || params.fallbackToDate;
  const fromDt = parseStrictUtcDate(fromDate);
  const toDt = parseStrictUtcDate(toDate);
  const actualDays = fromDt && toDt ? Math.max(1, Math.floor((toDt.getTime() - fromDt.getTime()) / MS_PER_DAY) + 1) : Math.max(1, params.fallbackWindowDays);
  const dailyTotals = /* @__PURE__ */ new Map();
  const storeTotals = /* @__PURE__ */ new Map();
  const topReleases = [];
  let totalStreams = 0;
  let totalPreviousStreams = 0;
  let hasAnyPreviousWindow = false;
  let freshness = null;
  for (const item of items) {
    const perf = item.current;
    if (!freshness && perf.freshness) {
      freshness = perf.freshness;
    }
    const releaseTotal = perf.kpis?.totalStreams ?? 0;
    totalStreams += releaseTotal;
    if (item.previous) {
      hasAnyPreviousWindow = true;
      totalPreviousStreams += item.previous.kpis?.totalStreams ?? 0;
    }
    for (const m of perf.metrics || []) {
      dailyTotals.set(m.eventDate, (dailyTotals.get(m.eventDate) || 0) + (m.streamsCount || 0));
    }
    let youtubeViews = 0;
    let storeStreams = 0;
    for (const d of perf.distributors || []) {
      const existing = storeTotals.get(d.id);
      storeTotals.set(d.id, {
        id: d.id,
        name: d.name,
        total: (existing?.total || 0) + (d.total || 0)
      });
      if (d.id === -1300 || d.name.toLowerCase().includes("youtube music")) {
        youtubeViews += d.total || 0;
      } else {
        storeStreams += d.total || 0;
      }
    }
    if ((perf.distributors || []).length === 0 && releaseTotal > 0) {
      storeStreams = releaseTotal;
    }
    topReleases.push({
      releaseId: item.release.once_release_id || perf.releaseId,
      zedbuteReleaseId: item.release.id,
      title: item.release.title,
      primaryArtistName: item.release.primary_artist,
      coverArtFileUrl: item.release.cover_art_url || null,
      streamsCount: releaseTotal,
      storeStreams,
      youtubeViews
    });
  }
  const metrics = Array.from(dailyTotals.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([eventDate, streamsCount]) => ({ eventDate, streamsCount }));
  const topStores = Array.from(storeTotals.values()).sort(
    (a, b) => b.total - a.total
  );
  topReleases.sort((a, b) => b.streamsCount - a.streamsCount);
  const avgDailyStreams = Number((totalStreams / actualDays).toFixed(1));
  let periodChangePct = null;
  if (items.length === 1 && items[0].current.kpis?.periodChangePct !== void 0) {
    periodChangePct = items[0].current.kpis.periodChangePct;
  } else if (hasAnyPreviousWindow && totalPreviousStreams > 0) {
    periodChangePct = Number(
      ((totalStreams - totalPreviousStreams) / totalPreviousStreams * 100).toFixed(1)
    );
  }
  const leadingStore = topStores[0];
  const topStore = leadingStore && totalStreams > 0 ? {
    name: leadingStore.name,
    share: Number((leadingStore.total / totalStreams).toFixed(4))
  } : null;
  return {
    fromDate,
    toDate,
    kpis: {
      totalStreams,
      avgDailyStreams,
      periodChangePct,
      topStore
    },
    metrics,
    topStores,
    topReleases,
    freshness
  };
}
async function fetchPerformancesForReleases(params) {
  const results = [];
  let notDistributedCount = 0;
  let authFailure;
  const settled = await Promise.allSettled(
    params.entries.map(async ({ release, token }) => {
      const onceId = release.once_release_id;
      const current = await onceMcpClient.getReleasePerformance(
        {
          releaseId: onceId,
          fromDate: params.dateRange.omitDatesOnDirectSummary ? void 0 : params.dateRange.fromDate,
          toDate: params.dateRange.omitDatesOnDirectSummary ? void 0 : params.dateRange.toDate,
          includeTracks: false
        },
        token
      );
      let previous = null;
      if (params.fetchPreviousForGrowth && params.dateRange.previousWindow && params.entries.length > 1) {
        try {
          previous = await onceMcpClient.getReleasePerformance(
            {
              releaseId: onceId,
              fromDate: params.dateRange.previousWindow.fromDate,
              toDate: params.dateRange.previousWindow.toDate,
              includeTracks: false
            },
            token
          );
        } catch {
          previous = null;
        }
      }
      return { release, current, previous };
    })
  );
  for (const outcome of settled) {
    if (outcome.status === "fulfilled") {
      results.push(outcome.value);
    } else {
      const err = outcome.reason;
      if (err instanceof OnceMcpError) {
        if (err.code === "release_not_distributed" || err.status === 409) {
          notDistributedCount++;
          continue;
        }
        if (err.status === 401 || err.status === 403) {
          authFailure = err;
        }
      }
    }
  }
  return { results, authFailure, notDistributedCount };
}
async function buildArtistAnalyticsOverview(authUser, dateRange) {
  const ownedReleases = await getUserOwnedReleases(authUser);
  const onceReleases = ownedReleases.filter((r) => Boolean(r.once_release_id));
  const availableReleases = onceReleases.map(toReleaseOption);
  const { token, isDedicatedUserToken } = await resolveOnceTokenForUser(authUser.id);
  if (!token) {
    return {
      configured: false,
      hasDistributedReleases: onceReleases.some((r) => DISTRIBUTABLE_STATUSES.has(r.status)),
      preset: dateRange.preset,
      fromDate: dateRange.fromDate,
      toDate: dateRange.toDate,
      minAllowedDate: dateRange.minAllowedDate,
      maxAllowedDate: dateRange.maxAllowedDate,
      scopeMode: isDedicatedUserToken ? "artist_account" : "owned_releases_aggregated",
      releasesCount: ownedReleases.length,
      distributedReleasesCount: onceReleases.length,
      availableReleases,
      kpis: { totalStreams: 0, avgDailyStreams: 0, periodChangePct: null, topStore: null },
      metrics: [],
      topStores: [],
      topReleases: [],
      freshness: null,
      notice: "Streaming analytics credentials are not configured yet on the server."
    };
  }
  if (isDedicatedUserToken) {
    const summary = await onceMcpClient.getPerformanceSummary(
      {
        fromDate: dateRange.omitDatesOnDirectSummary ? void 0 : dateRange.fromDate,
        toDate: dateRange.omitDatesOnDirectSummary ? void 0 : dateRange.toDate,
        topReleasesLimit: 20,
        topStoresLimit: 20
      },
      token
    );
    const onceIdToZedbuteId = new Map(
      onceReleases.map((r) => [r.once_release_id, r.id])
    );
    return {
      configured: true,
      hasDistributedReleases: summary.releases.total > 0 || onceReleases.length > 0,
      preset: dateRange.preset,
      fromDate: summary.fromDate || dateRange.fromDate,
      toDate: summary.toDate || dateRange.toDate,
      minAllowedDate: dateRange.minAllowedDate,
      maxAllowedDate: dateRange.maxAllowedDate,
      scopeMode: "artist_account",
      releasesCount: Math.max(ownedReleases.length, summary.releases?.total || 0),
      distributedReleasesCount: summary.releases?.withRevelatorId || onceReleases.length,
      availableReleases,
      kpis: summary.kpis,
      metrics: summary.metrics || [],
      topStores: summary.topStores || [],
      topReleases: (summary.topReleases || []).map((rel) => ({
        ...rel,
        zedbuteReleaseId: onceIdToZedbuteId.get(rel.releaseId)
      })),
      freshness: summary.freshness || null
    };
  }
  if (onceReleases.length === 0) {
    return {
      configured: true,
      hasDistributedReleases: false,
      preset: dateRange.preset,
      fromDate: dateRange.fromDate,
      toDate: dateRange.toDate,
      minAllowedDate: dateRange.minAllowedDate,
      maxAllowedDate: dateRange.maxAllowedDate,
      scopeMode: "owned_releases_aggregated",
      releasesCount: ownedReleases.length,
      distributedReleasesCount: 0,
      availableReleases: [],
      kpis: { totalStreams: 0, avgDailyStreams: 0, periodChangePct: null, topStore: null },
      metrics: [],
      topStores: [],
      topReleases: [],
      freshness: null,
      notice: "You do not have any distributed releases yet. After a release is approved and distributed, daily streaming data will appear here."
    };
  }
  const { results, authFailure, notDistributedCount } = await fetchPerformancesForReleases({
    entries: onceReleases.map((release) => ({ release, token })),
    dateRange,
    fetchPreviousForGrowth: true
  });
  if (results.length === 0 && authFailure) {
    throw authFailure;
  }
  const aggregated = aggregateReleasePerformances({
    items: results,
    fallbackFromDate: dateRange.fromDate,
    fallbackToDate: dateRange.toDate,
    fallbackWindowDays: dateRange.windowDays
  });
  return {
    configured: true,
    hasDistributedReleases: results.length > 0,
    preset: dateRange.preset,
    fromDate: aggregated.fromDate,
    toDate: aggregated.toDate,
    minAllowedDate: dateRange.minAllowedDate,
    maxAllowedDate: dateRange.maxAllowedDate,
    scopeMode: "owned_releases_aggregated",
    releasesCount: ownedReleases.length,
    distributedReleasesCount: results.length,
    availableReleases,
    kpis: aggregated.kpis,
    metrics: aggregated.metrics,
    topStores: aggregated.topStores,
    topReleases: aggregated.topReleases,
    freshness: aggregated.freshness,
    notice: results.length === 0 && notDistributedCount > 0 ? "Your releases have not finished distribution yet. Streaming analytics become available after distribution and store reporting." : void 0
  };
}
async function buildReleaseAnalytics(authUser, releaseIdOrOnceId, dateRange, distributorId) {
  const ownership = await getVerifiedOwnedRelease(releaseIdOrOnceId, authUser);
  if ("error" in ownership) {
    throw new OnceMcpError({
      status: ownership.status,
      code: ownership.status === 403 ? "forbidden" : "invalid_params",
      message: ownership.error
    });
  }
  const release = ownership.release;
  const releaseOption = toReleaseOption(release);
  if (!release.once_release_id) {
    return {
      configured: true,
      release: releaseOption,
      preset: dateRange.preset,
      fromDate: dateRange.fromDate,
      toDate: dateRange.toDate,
      minAllowedDate: dateRange.minAllowedDate,
      maxAllowedDate: dateRange.maxAllowedDate,
      distributorId: distributorId ?? null,
      notDistributed: true,
      kpis: { totalStreams: 0, avgDailyStreams: 0, periodChangePct: null, topStore: null },
      metrics: [],
      distributors: [],
      platformHighlights: {
        spotifyStreams: 0,
        appleMusicStreams: 0,
        youtubeMusicViews: 0,
        otherStoresStreams: 0
      },
      tracks: [],
      storeScope: null,
      freshness: null,
      notice: "This release has not been assigned a distribution ID or distributed yet."
    };
  }
  const { token } = await resolveOnceTokenForUser(authUser.id);
  if (!token) {
    return {
      configured: false,
      release: releaseOption,
      preset: dateRange.preset,
      fromDate: dateRange.fromDate,
      toDate: dateRange.toDate,
      minAllowedDate: dateRange.minAllowedDate,
      maxAllowedDate: dateRange.maxAllowedDate,
      distributorId: distributorId ?? null,
      kpis: { totalStreams: 0, avgDailyStreams: 0, periodChangePct: null, topStore: null },
      metrics: [],
      distributors: [],
      platformHighlights: {
        spotifyStreams: 0,
        appleMusicStreams: 0,
        youtubeMusicViews: 0,
        otherStoresStreams: 0
      },
      tracks: [],
      storeScope: null,
      freshness: null,
      notice: "Streaming analytics credentials are not configured on the server."
    };
  }
  try {
    const perf = await onceMcpClient.getReleasePerformance(
      {
        releaseId: release.once_release_id,
        fromDate: dateRange.omitDatesOnDirectSummary ? void 0 : dateRange.fromDate,
        toDate: dateRange.omitDatesOnDirectSummary ? void 0 : dateRange.toDate,
        distributorId,
        includeTracks: true
      },
      token
    );
    let spotifyStreams = 0;
    let appleMusicStreams = 0;
    let youtubeMusicViews = 0;
    let otherStoresStreams = 0;
    for (const store of perf.distributors || []) {
      const lower = store.name.toLowerCase();
      if (store.id === 9 || lower.includes("spotify")) {
        spotifyStreams += store.total || 0;
      } else if (store.id === 1 || lower.includes("apple music")) {
        appleMusicStreams += store.total || 0;
      } else if (store.id === -1300 || lower.includes("youtube music")) {
        youtubeMusicViews += store.total || 0;
      } else {
        otherStoresStreams += store.total || 0;
      }
    }
    return {
      configured: true,
      release: releaseOption,
      preset: dateRange.preset,
      fromDate: perf.fromDate || dateRange.fromDate,
      toDate: perf.toDate || dateRange.toDate,
      minAllowedDate: dateRange.minAllowedDate,
      maxAllowedDate: dateRange.maxAllowedDate,
      distributorId: perf.distributorId ?? distributorId ?? null,
      kpis: perf.kpis,
      metrics: perf.metrics || [],
      distributors: perf.distributors || [],
      platformHighlights: {
        spotifyStreams,
        appleMusicStreams,
        youtubeMusicViews,
        otherStoresStreams
      },
      tracks: perf.tracks || [],
      storeScope: perf.storeScope ?? null,
      freshness: perf.freshness || null
    };
  } catch (err) {
    if (err instanceof OnceMcpError && (err.code === "release_not_distributed" || err.status === 409)) {
      return {
        configured: true,
        release: releaseOption,
        preset: dateRange.preset,
        fromDate: dateRange.fromDate,
        toDate: dateRange.toDate,
        minAllowedDate: dateRange.minAllowedDate,
        maxAllowedDate: dateRange.maxAllowedDate,
        distributorId: distributorId ?? null,
        notDistributed: true,
        kpis: { totalStreams: 0, avgDailyStreams: 0, periodChangePct: null, topStore: null },
        metrics: [],
        distributors: [],
        platformHighlights: {
          spotifyStreams: 0,
          appleMusicStreams: 0,
          youtubeMusicViews: 0,
          otherStoresStreams: 0
        },
        tracks: [],
        storeScope: null,
        freshness: null,
        notice: "This release has not been distributed yet. Streaming metrics begin appearing after store delivery and reporting."
      };
    }
    throw err;
  }
}
async function buildAdminAnalyticsOverview(authUser, dateRange) {
  if (!authUser.isAdmin) {
    throw new OnceMcpError({
      status: 403,
      code: "forbidden",
      message: "Administrator access required"
    });
  }
  const managedReleases = await getAllManagedReleases(authUser);
  const managedOnceReleases = managedReleases.filter((r) => Boolean(r.once_release_id));
  const managedArtistIds = new Set(managedReleases.map((r) => r.user_id));
  const tokenCache = /* @__PURE__ */ new Map();
  const entries = [];
  for (const rel of managedOnceReleases) {
    let tok = tokenCache.get(rel.user_id);
    if (tok === void 0) {
      const resolved = await resolveOnceTokenForUser(rel.user_id);
      tok = resolved.token;
      tokenCache.set(rel.user_id, tok);
    }
    if (tok) {
      entries.push({ release: rel, token: tok });
    }
  }
  const hasAnyToken = Boolean(getEnvVar("ONCE_ACCESS_TOKEN")) || entries.length > 0;
  if (!hasAnyToken) {
    return {
      configured: false,
      preset: dateRange.preset,
      fromDate: dateRange.fromDate,
      toDate: dateRange.toDate,
      minAllowedDate: dateRange.minAllowedDate,
      maxAllowedDate: dateRange.maxAllowedDate,
      managedArtistsCount: managedArtistIds.size,
      managedReleasesCount: managedReleases.length,
      distributedReleasesCount: 0,
      kpis: { totalStreams: 0, avgDailyStreams: 0, periodChangePct: null, topStore: null },
      metrics: [],
      topStores: [],
      topReleases: [],
      freshness: null,
      notice: "Streaming analytics credentials are not configured yet on the server to retrieve Zedbute-managed artist performance."
    };
  }
  if (entries.length === 0) {
    return {
      configured: true,
      preset: dateRange.preset,
      fromDate: dateRange.fromDate,
      toDate: dateRange.toDate,
      minAllowedDate: dateRange.minAllowedDate,
      maxAllowedDate: dateRange.maxAllowedDate,
      managedArtistsCount: managedArtistIds.size,
      managedReleasesCount: managedReleases.length,
      distributedReleasesCount: 0,
      kpis: { totalStreams: 0, avgDailyStreams: 0, periodChangePct: null, topStore: null },
      metrics: [],
      topStores: [],
      topReleases: [],
      freshness: null,
      notice: "No Zedbute-managed releases are ready for analytics reporting yet."
    };
  }
  const { results, authFailure, notDistributedCount } = await fetchPerformancesForReleases({
    entries,
    dateRange,
    fetchPreviousForGrowth: true
  });
  if (results.length === 0 && authFailure) {
    throw authFailure;
  }
  const aggregated = aggregateReleasePerformances({
    items: results,
    fallbackFromDate: dateRange.fromDate,
    fallbackToDate: dateRange.toDate,
    fallbackWindowDays: dateRange.windowDays
  });
  return {
    configured: true,
    preset: dateRange.preset,
    fromDate: aggregated.fromDate,
    toDate: aggregated.toDate,
    minAllowedDate: dateRange.minAllowedDate,
    maxAllowedDate: dateRange.maxAllowedDate,
    managedArtistsCount: managedArtistIds.size,
    managedReleasesCount: managedReleases.length,
    distributedReleasesCount: results.length,
    kpis: aggregated.kpis,
    metrics: aggregated.metrics,
    topStores: aggregated.topStores,
    topReleases: aggregated.topReleases,
    freshness: aggregated.freshness,
    notice: results.length === 0 && notDistributedCount > 0 ? "Zedbute-managed releases have not completed store distribution yet." : void 0
  };
}

// server/once/validation.ts
var ONCE_AUDIO_REQUIREMENTS = {
  acceptedFormats: ["WAV", "FLAC", "MP3", "AAC", "M4A", "OGG", "AIFF", "MP4"],
  acceptedExtensions: [".wav", ".flac", ".mp3", ".aac", ".m4a", ".ogg", ".aiff", ".aif", ".mp4"],
  acceptedMimePrefixes: [
    "audio/wav",
    "audio/x-wav",
    "audio/wave",
    "audio/flac",
    "audio/x-flac",
    "audio/mpeg",
    "audio/mp3",
    "audio/aac",
    "audio/mp4",
    "audio/x-m4a",
    "audio/m4a",
    "audio/ogg",
    "audio/aiff",
    "audio/x-aiff",
    "video/mp4"
  ],
  recommendedFormat: "WAV (16-bit or 24-bit, 44.1 kHz+)",
  maxFileSizeBytes: 1024 * 1024 * 1024,
  // 1 GB per ONCE FAQ / Releasing Music guide (200 MB chunk/MCP recommended)
  recommendedMaxFileSizeBytes: 200 * 1024 * 1024,
  chunkThresholdBytes: 4 * 1024 * 1024,
  // Use chunked upload session above 4 MB
  recommendedChunkBytes: 5 * 1024 * 1024,
  minSampleRateHz: 44100,
  recommendedSampleRateHz: 44100,
  minBitDepth: 16,
  minDurationSeconds: 10,
  recommendedMinDurationSeconds: 30
};
var ONCE_COVER_ART_REQUIREMENTS = {
  acceptedFormats: ["JPEG", "PNG"],
  acceptedMimeTypes: ["image/jpeg", "image/jpg", "image/png"],
  acceptedExtensions: [".jpg", ".jpeg", ".png"],
  minDimensionPx: 1400,
  // Modern DSP/ONCE standard (recommended 3000x3000)
  recommendedDimensionPx: 3e3,
  maxDimensionPx: 6e3,
  aspectRatio: 1,
  // Strict 1:1 square
  maxFileSizeBytes: 50 * 1024 * 1024
  // 50 MB max per ONCE upload limits
};
var ONCE_FALLBACK_STORES = {
  stores: [
    { storeId: 1, name: "Apple Music", featured: true, enabledByDefault: true, partnerOnly: false, aliases: ["itunes", "apple"] },
    { storeId: 9, name: "Spotify", featured: true, enabledByDefault: true, partnerOnly: false, aliases: ["spotify"] },
    { storeId: 13, name: "YouTube Music", featured: true, enabledByDefault: true, partnerOnly: false, aliases: ["youtube", "yt"] },
    { storeId: 319, name: "TikTok", featured: true, enabledByDefault: true, partnerOnly: false, aliases: ["tiktok", "bytedance"] },
    { storeId: 321, name: "Boomplay", featured: true, enabledByDefault: true, partnerOnly: false, aliases: ["boomplay"] },
    { storeId: 334, name: "Audiomack", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["audiomack"] },
    { storeId: 17, name: "Amazon", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["amazon", "amazon music"] },
    { storeId: 14, name: "Tidal", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["tidal"] },
    { storeId: 68, name: "SoundCloud", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["soundcloud"] },
    { storeId: 41, name: "Pandora", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["pandora"] },
    { storeId: 85, name: "iHeartRadio", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["iheart", "iheartradio"] },
    { storeId: 91, name: "Anghami", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["anghami"] },
    { storeId: 110, name: "Jiosaavn", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["jiosaavn", "saavn"] },
    { storeId: 323, name: "Snap", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["snap", "snapchat"] },
    { storeId: 309, name: "Facebook Audio Library", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["facebook", "instagram", "meta"] },
    { storeId: 315, name: "Mixcloud", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["mixcloud"] },
    { storeId: 371, name: "JOOX", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["joox"] },
    { storeId: 45, name: "KKBOX", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["kkbox"] },
    { storeId: 19, name: "Nuuday", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["nuuday", "yousee"] },
    { storeId: 52, name: "iMusica", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["imusica"] },
    { storeId: 130, name: "AWA", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["awa"] },
    { storeId: 264, name: "NetEase", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["netease"] },
    { storeId: 324, name: "Peloton", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["peloton"] },
    { storeId: 416, name: "Flo", featured: false, enabledByDefault: true, partnerOnly: false, aliases: ["flo"] },
    { storeId: 307, name: "YouTube Content ID", featured: false, enabledByDefault: false, partnerOnly: true, aliases: ["youtube cid", "content id"] },
    { storeId: 310, name: "Facebook Rights Manager", featured: false, enabledByDefault: false, partnerOnly: true, aliases: ["fb rights", "meta rights"] }
  ],
  defaultStoreIds: [1, 9, 13, 319, 321, 334, 17, 14, 68, 41, 85, 91, 110, 323, 309, 315, 371, 45, 19, 52, 130, 264, 324, 416],
  selectionSemantics: "Pass a non-empty array of supported DSP store IDs or null for all supported stores. Empty array is invalid."
};
var ONCE_OPENAPI_RELEASE_SCHEMA = {
  source: "openapi_spec",
  version: "1.0.0",
  requiredReleaseFields: [
    "title",
    "primary_artist_name",
    "genre",
    "release_date",
    "cover_art_file_url"
  ],
  recommendedModernReleaseFields: [
    "distribution_store_ids",
    "label",
    "audio_language",
    "metadata_language",
    "pline_year",
    "pline_owner",
    "cline_year",
    "cline_owner",
    "contributors"
  ],
  requiredTrackFields: [
    "title",
    "audio_file_url",
    "explicit_flag",
    "writers"
  ],
  recommendedModernTrackFields: [
    "track_type",
    "language",
    "pline_year",
    "pline_owner",
    "cline_year",
    "cline_owner",
    "contributors",
    "preview_start_seconds"
  ],
  audioRequirements: ONCE_AUDIO_REQUIREMENTS,
  coverArtRequirements: ONCE_COVER_ART_REQUIREMENTS,
  enums: {
    releaseType: ["single", "ep", "album"],
    trackType: ["original", "cover", "public_domain"],
    contributorSongwriterRoles: ["Songwriter", "Composer", "Lyricist", "Writer"],
    contributorProfessionalRoles: ["Producer", "Engineer", "Remixer", "Featuring", "Mixing", "Mastering"]
  }
};
var GENERIC_ARTIST_PATTERNS = [
  /^asmr$/i,
  /^binaural beats?$/i,
  /^edm$/i,
  /^healing meditation frequency$/i,
  /^solfeggio frequencies( tones)?$/i,
  /^christmas (music|songs)$/i,
  /^yoga music$/i,
  /^study music$/i,
  /^sleep music$/i,
  /^kinderliedjes$/i,
  /^kindermuziek$/i,
  /^children'?s music$/i,
  /^gaming music$/i,
  /^holiday music$/i,
  /^nature sounds$/i,
  /^white noise$/i,
  /^lofi chill beats$/i,
  /^chill beats$/i,
  /^relaxing music$/i,
  /^various(\s+(artists?|hits))?$/i,
  /^unknown\s+artists?$/i
];
var PLACEHOLDER_TITLE_PATTERNS = [
  /^track\s*\d*$/i,
  /^untitled(\s*\d*)?$/i,
  /^song\s*\d*$/i,
  /^audio\s*\d*$/i,
  /^test(\s*\d*)?$/i,
  /\.(wav|mp3|flac|aac|m4a|ogg|aiff|mp4)$/i
];
var UGC_RESTRICTED_LANGUAGES = /* @__PURE__ */ new Set(["hi", "ur", "id", "vi", "pt", "pt-br", "tr", "yo"]);
var UGC_STORE_IDS = /* @__PURE__ */ new Set([307, 310]);
var FORBIDDEN_SYMBOL_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}©™]/u;
var CJK_KANA_HANGUL_REGEX = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/;
var cachedRules = null;
var cachedSchema = null;
var CACHE_TTL_MS = 15 * 60 * 1e3;
async function getOnceMetadataRulesWithCache() {
  if (cachedRules && Date.now() - cachedRules.fetchedAt < CACHE_TTL_MS) {
    return cachedRules.value;
  }
  try {
    const res = await onceClient.getMetadataRules();
    const val = { markdown: res.markdown || "", source: "live" };
    cachedRules = { value: val, fetchedAt: Date.now() };
    return val;
  } catch {
    return {
      markdown: "# ZedBute Metadata Rules\n\n- Provide a real performing artist name (no generic genre/mood search names).\n- Every track needs at least one writer with a full legal name (first and last name).\n- Set track_type to original, cover, or public_domain.\n- Provide release & track C-line/P-line copyright owner & year and Producer/Engineer contributors.\n- Square JPG/PNG cover art (3000x3000 recommended, min 1400x1400).\n- Supported audio: WAV (16/24-bit, 44.1 kHz+ recommended), FLAC, MP3, AAC, M4A, OGG, AIFF, MP4.",
      source: "cached_spec"
    };
  }
}
async function getOnceReleaseSchemaWithCache(token) {
  if (cachedSchema && Date.now() - cachedSchema.fetchedAt < CACHE_TTL_MS && !token) {
    return { schema: cachedSchema.value, source: "openapi_spec" };
  }
  if (token) {
    try {
      const liveSchema = await onceClient.getReleaseSchema(token);
      return {
        schema: {
          ...ONCE_OPENAPI_RELEASE_SCHEMA,
          liveOnceSchema: liveSchema,
          source: "live"
        },
        source: "live"
      };
    } catch {
    }
  }
  cachedSchema = { value: ONCE_OPENAPI_RELEASE_SCHEMA, fetchedAt: Date.now() };
  return { schema: ONCE_OPENAPI_RELEASE_SCHEMA, source: "openapi_spec" };
}
function isFullLegalName(name) {
  const trimmed = name.trim();
  if (!trimmed) return false;
  if (CJK_KANA_HANGUL_REGEX.test(trimmed)) {
    return trimmed.length >= 2;
  }
  const parts = trimmed.split(/[\s\u3000\u30FB]+/).filter(Boolean);
  if (parts.length < 2) return false;
  return parts.every((part) => part.replace(/['’.-]/g, "").length >= 2);
}
function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
function isValidIsrc(isrc) {
  const normalized = isrc.replace(/[-\s]/g, "").toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]{3}\d{2}\d{5}$/.test(normalized);
}
function isValidSpotifyArtistUrl(url) {
  return /^https:\/\/open\.spotify\.com\/artist\/[A-Za-z0-9]+(\?.*)?$/.test(url.trim());
}
function isValidAppleMusicArtistUrl(url) {
  return /^https:\/\/music\.apple\.com\/[a-z]{2}\/artist\/[^/]+\/\d+(\?.*)?$/i.test(url.trim());
}
function validateAudioMetadata(audioMeta, trackIndex) {
  const issues = [];
  if (!audioMeta) return issues;
  const prefix = `tracks[${trackIndex}]`;
  const rawName = typeof audioMeta.fileName === "string" ? audioMeta.fileName : "";
  const rawFormat = typeof audioMeta.format === "string" ? audioMeta.format : "";
  const extFromName = rawName.includes(".") ? "." + (rawName.split(".").pop()?.toLowerCase() || "") : "";
  const extFromFmt = rawFormat ? "." + rawFormat.replace(/^\./, "").toLowerCase() : "";
  const ext = extFromName || extFromFmt;
  const mimeLower = (audioMeta.mimeType || "").toLowerCase();
  const extAllowed = ext ? ONCE_AUDIO_REQUIREMENTS.acceptedExtensions.includes(ext) : false;
  const mimeAllowed = mimeLower ? ONCE_AUDIO_REQUIREMENTS.acceptedMimePrefixes.some((m) => mimeLower.startsWith(m)) : false;
  if ((ext || mimeLower) && !extAllowed && !mimeAllowed) {
    issues.push({
      field: `${prefix}.audio_file_url`,
      code: "unsupported_audio_format",
      severity: "error",
      message: `Track ${trackIndex + 1} uses an unsupported audio format (${audioMeta.format || ext}). Please upload WAV (recommended), FLAC, MP3, AAC, M4A, OGG, AIFF, or MP4.`
    });
  }
  if (typeof audioMeta.fileSizeBytes === "number" && audioMeta.fileSizeBytes > ONCE_AUDIO_REQUIREMENTS.maxFileSizeBytes) {
    issues.push({
      field: `${prefix}.audio_file_url`,
      code: "audio_file_too_large",
      severity: "error",
      message: `Track ${trackIndex + 1} exceeds the 1 GB maximum file size.`
    });
  }
  if (typeof audioMeta.durationSeconds === "number") {
    if (audioMeta.durationSeconds < ONCE_AUDIO_REQUIREMENTS.minDurationSeconds) {
      issues.push({
        field: `${prefix}.audio_file_url`,
        code: "audio_too_short",
        severity: "error",
        message: `Track ${trackIndex + 1} is too short (${audioMeta.durationSeconds.toFixed(1)}s). Audio tracks must be at least ${ONCE_AUDIO_REQUIREMENTS.minDurationSeconds} seconds long.`
      });
    } else if (audioMeta.durationSeconds < ONCE_AUDIO_REQUIREMENTS.recommendedMinDurationSeconds) {
      issues.push({
        field: `${prefix}.audio_file_url`,
        code: "audio_short_warning",
        severity: "warning",
        message: `Track ${trackIndex + 1} is under 30 seconds (${audioMeta.durationSeconds.toFixed(0)}s). Some streaming stores prefer tracks of 30 seconds or longer.`
      });
    }
  }
  if (typeof audioMeta.sampleRateHz === "number" && audioMeta.sampleRateHz < ONCE_AUDIO_REQUIREMENTS.minSampleRateHz) {
    issues.push({
      field: `${prefix}.audio_file_url`,
      code: "sample_rate_too_low",
      severity: "error",
      message: `Track ${trackIndex + 1} sample rate is ${(audioMeta.sampleRateHz / 1e3).toFixed(1)} kHz. Stores require at least 44.1 kHz.`
    });
  }
  if (typeof audioMeta.bitDepth === "number" && audioMeta.bitDepth > 0 && audioMeta.bitDepth < ONCE_AUDIO_REQUIREMENTS.minBitDepth) {
    issues.push({
      field: `${prefix}.audio_file_url`,
      code: "bit_depth_too_low",
      severity: "error",
      message: `Track ${trackIndex + 1} bit depth is ${audioMeta.bitDepth}-bit. Please export at 16-bit or 24-bit audio quality.`
    });
  }
  return issues;
}
function validateCoverArtMetadata(coverMeta, distributionMode = "once_api") {
  const issues = [];
  if (!coverMeta) return issues;
  const mime = (coverMeta.mimeType || "").toLowerCase();
  const rawCoverName = typeof coverMeta.fileName === "string" ? coverMeta.fileName : "";
  const ext = rawCoverName.includes(".") ? "." + (rawCoverName.split(".").pop()?.toLowerCase() || "") : "";
  if ((mime || ext) && !ONCE_COVER_ART_REQUIREMENTS.acceptedMimeTypes.includes(mime) && !ONCE_COVER_ART_REQUIREMENTS.acceptedExtensions.includes(ext)) {
    issues.push({
      field: "release.cover_art_file_url",
      code: "unsupported_cover_format",
      severity: "error",
      message: "Cover art must be a JPG or PNG image file."
    });
  }
  if (typeof coverMeta.fileSizeBytes === "number" && coverMeta.fileSizeBytes > ONCE_COVER_ART_REQUIREMENTS.maxFileSizeBytes) {
    issues.push({
      field: "release.cover_art_file_url",
      code: "cover_file_too_large",
      severity: "error",
      message: "Cover art file is larger than 50 MB. Please upload a JPG or PNG under 50 MB."
    });
  }
  if (coverMeta.width !== coverMeta.height) {
    issues.push({
      field: "release.cover_art_file_url",
      code: "cover_not_square",
      severity: "error",
      message: `Cover art must be an exact square (1:1 aspect ratio). Yours is ${coverMeta.width}\xD7${coverMeta.height}px.`
    });
  }
  const minPx = distributionMode === "once_api" ? ONCE_COVER_ART_REQUIREMENTS.minDimensionPx : 1e3;
  if (coverMeta.width < minPx || coverMeta.height < minPx) {
    issues.push({
      field: "release.cover_art_file_url",
      code: "cover_too_small",
      severity: "error",
      message: `Cover art must be at least ${minPx}\xD7${minPx} pixels (3000\xD73000 recommended). Yours is ${coverMeta.width}\xD7${coverMeta.height}px.`
    });
  } else if (coverMeta.width < ONCE_COVER_ART_REQUIREMENTS.recommendedDimensionPx) {
    issues.push({
      field: "release.cover_art_file_url",
      code: "cover_below_recommended",
      severity: "warning",
      message: `Your cover art (${coverMeta.width}\xD7${coverMeta.height}px) is accepted, though 3000\xD73000px is recommended for sharp display across all DSPs.`
    });
  }
  if (coverMeta.width > ONCE_COVER_ART_REQUIREMENTS.maxDimensionPx || coverMeta.height > ONCE_COVER_ART_REQUIREMENTS.maxDimensionPx) {
    issues.push({
      field: "release.cover_art_file_url",
      code: "cover_too_large",
      severity: "error",
      message: `Cover art dimensions cannot exceed ${ONCE_COVER_ART_REQUIREMENTS.maxDimensionPx}\xD7${ONCE_COVER_ART_REQUIREMENTS.maxDimensionPx} pixels.`
    });
  }
  return issues;
}
async function validateReleaseSubmission(params) {
  const { release = {}, tracks = [], distributionMode = "once_api", token } = params;
  const [rulesResult, schemaResult] = await Promise.all([
    getOnceMetadataRulesWithCache(),
    getOnceReleaseSchemaWithCache(token)
  ]);
  const errors = [];
  const warnings = [];
  const missingFields = [];
  const addError = (field, code, message, markMissing = false) => {
    errors.push({ field, code, message, severity: "error" });
    if (markMissing) missingFields.push(field);
  };
  const addWarning = (field, code, message) => {
    warnings.push({ field, code, message, severity: "warning" });
  };
  const primaryArtist = (release.primary_artist_name || "").trim();
  if (!primaryArtist) {
    addError("release.primary_artist_name", "required_field", "Enter your primary artist or band name.", true);
  } else {
    const artistWithoutForbiddenSymbols = primaryArtist.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}©™]/gu, "").trim();
    if (GENERIC_ARTIST_PATTERNS.some(
      (p) => p.test(primaryArtist) || (artistWithoutForbiddenSymbols ? p.test(artistWithoutForbiddenSymbols) : false)
    )) {
      addError(
        "release.primary_artist_name",
        "generic_artist_name",
        `"${primaryArtist}" looks like a generic category or playlist name. Streaming stores require a real artist, duo, or band name.`
      );
    }
    if (FORBIDDEN_SYMBOL_REGEX.test(primaryArtist)) {
      addError(
        "release.primary_artist_name",
        "forbidden_symbols",
        "Primary artist name cannot include emojis, \xA9, or \u2122 symbols."
      );
    }
    if (/\b(records|entertainment|llc|ltd|inc\.?)\b/i.test(primaryArtist)) {
      addWarning(
        "release.primary_artist_name",
        "company_as_artist",
        "Artist name looks like a record label or company. Make sure this is an actual performing artist name."
      );
    }
  }
  if (Array.isArray(release.primary_artists) && release.primary_artists.length > 0) {
    if (primaryArtist.toLowerCase() === "various artists" && release.primary_artists.length > 1) {
      addError(
        "release.primary_artists",
        "various_artists_with_named_primaries",
        'When the release artist is "Various Artists", do not add extra release-level primary artists\u2014credit them on their individual tracks instead.'
      );
    }
    if (release.primary_artists.length > 4) {
      addError(
        "release.primary_artists",
        "album_primary_artist_overflow",
        "You can list at most 4 primary artists at the release level. Move extra collaborators to individual track credits or use a Various Artists compilation."
      );
    }
    release.primary_artists.forEach((pa, idx) => {
      if (pa.spotify_artist_url && !isValidSpotifyArtistUrl(pa.spotify_artist_url)) {
        addError(
          `release.primary_artists[${idx}].spotify_artist_url`,
          "invalid_spotify_artist_url",
          `Spotify link for ${pa.name || `artist ${idx + 1}`} must be an artist profile URL (https://open.spotify.com/artist/...), not a track or album link.`
        );
      }
      if (pa.apple_music_artist_url && !isValidAppleMusicArtistUrl(pa.apple_music_artist_url)) {
        addError(
          `release.primary_artists[${idx}].apple_music_artist_url`,
          "invalid_apple_music_artist_url",
          `Apple Music link for ${pa.name || `artist ${idx + 1}`} must be an artist profile URL (https://music.apple.com/<country>/artist/.../<id>).`
        );
      }
    });
  }
  const title = (release.title || "").trim();
  const titleVersion = (release.title_version || "").trim();
  if (!title) {
    addError("release.title", "required_field", "Enter your release title.", true);
  } else {
    if (PLACEHOLDER_TITLE_PATTERNS.some((p) => p.test(title))) {
      addError(
        "release.title",
        "placeholder_title",
        `"${title}" looks like a placeholder or filename. Enter the real release title.`
      );
    }
    if (FORBIDDEN_SYMBOL_REGEX.test(title) || FORBIDDEN_SYMBOL_REGEX.test(titleVersion)) {
      addError(
        "release.title",
        "forbidden_symbols",
        "Release title and version cannot contain emojis, \xA9, or \u2122 symbols."
      );
    }
    if (/\b(feat\.?|ft\.?|featuring)\b/i.test(title)) {
      addError(
        "release.title",
        "featured_in_title",
        'Remove "feat. / ft." from the release title and enter featured artists in the Featured Artists field instead.'
      );
    }
    if (`${title}${titleVersion ? ` (${titleVersion})` : ""}`.length > 150) {
      addWarning(
        "release.title",
        "title_too_long",
        "Release title plus version is over 150 characters, which some stores may reject or shorten."
      );
    }
  }
  if (/^cover$/i.test(titleVersion)) {
    addError(
      "release.title_version",
      "bare_cover_version",
      'Do not put the bare word "Cover" in the title version. Set track type to "Cover" instead (or use a specific qualifier like "Acoustic Cover").'
    );
  }
  if (!release.genre || !release.genre.trim()) {
    addError("release.genre", "required_field", "Select a primary genre for your release.", true);
  }
  if (release.label && release.label.trim()) {
    const lbl = release.label.trim();
    if (/^various artists$/i.test(lbl) || /^\d+$/.test(lbl)) {
      addError(
        "release.label",
        "invalid_label",
        'Label name must be a real label or artist imprint\u2014not "Various Artists" or a plain number.'
      );
    }
    if (FORBIDDEN_SYMBOL_REGEX.test(lbl)) {
      addError("release.label", "forbidden_symbols", "Label name cannot contain emojis, \xA9, or \u2122 symbols.");
    }
  }
  if (!release.audio_language || !release.audio_language.trim()) {
    addError("release.audio_language", "required_field", "Select the primary audio language.", true);
  }
  const releaseDateStr = (release.release_date || "").trim();
  const todayStr = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  if (!releaseDateStr) {
    addError("release.release_date", "required_field", "Choose a target release date.", true);
  } else if (!isValidIsoDate(releaseDateStr)) {
    addError("release.release_date", "invalid_date", "Release date must be a valid calendar date in YYYY-MM-DD format.");
  } else {
    if (releaseDateStr < todayStr) {
      addWarning(
        "release.release_date",
        "past_release_date",
        "Your release date is in the past\u2014stores will push it live as soon as possible. For music released earlier, enter the past date under Original Release Date and set Release Date to today or later."
      );
    }
    const oneYearFromNow = /* @__PURE__ */ new Date();
    oneYearFromNow.setFullYear(oneYearFromNow.getFullYear() + 1);
    if (releaseDateStr > oneYearFromNow.toISOString().slice(0, 10)) {
      addWarning(
        "release.release_date",
        "far_future_release_date",
        "Release date is more than a year in the future. Double-check the year before submitting."
      );
    }
  }
  if (release.original_release_date && release.original_release_date.trim()) {
    const orig = release.original_release_date.trim();
    if (!isValidIsoDate(orig)) {
      addError("release.original_release_date", "invalid_date", "Original release date must be a valid YYYY-MM-DD date.");
    } else if (orig >= todayStr) {
      addWarning(
        "release.original_release_date",
        "original_date_not_past",
        "Original release date should be in the past (only used for previously released catalog music)."
      );
    }
  }
  if (release.upc && release.upc.trim()) {
    addWarning(
      "release.upc",
      "upc_auto_assigned",
      "ZedBute automatically generates a fresh UPC barcode at distribution; custom UPCs are ignored."
    );
  }
  const currentYear = (/* @__PURE__ */ new Date()).getFullYear();
  if (!release.cline_owner?.trim()) {
    addError("release.cline_owner", "required_field", "Enter the C-line copyright owner (usually your legal name or label).", true);
  } else if (FORBIDDEN_SYMBOL_REGEX.test(release.cline_owner)) {
    addError("release.cline_owner", "forbidden_symbols", "Copyright owner cannot contain emojis, \xA9, or \u2122 symbols.");
  }
  const clineYr = Number(release.cline_year);
  if (!release.cline_year || !/^\d{4}$/.test(String(release.cline_year)) || clineYr < 1900 || clineYr > currentYear + 2) {
    addError("release.cline_year", "invalid_copyright_year", "Enter a valid 4-digit C-line copyright year.", !release.cline_year);
  }
  if (!release.pline_owner?.trim()) {
    addError("release.pline_owner", "required_field", "Enter the P-line master recording owner (usually your legal name or label).", true);
  } else if (FORBIDDEN_SYMBOL_REGEX.test(release.pline_owner)) {
    addError("release.pline_owner", "forbidden_symbols", "P-line owner cannot contain emojis, \xA9, or \u2122 symbols.");
  }
  const plineYr = Number(release.pline_year);
  if (!release.pline_year || !/^\d{4}$/.test(String(release.pline_year)) || plineYr < 1900 || plineYr > currentYear + 2) {
    addError("release.pline_year", "invalid_copyright_year", "Enter a valid 4-digit P-line copyright year.", !release.pline_year);
  }
  const releaseContributors = Array.isArray(release.contributors) ? release.contributors : [];
  const hasProducer = releaseContributors.some((c) => c.role?.toLowerCase() === "producer" && c.name?.trim());
  if (!hasProducer) {
    addError("release.contributors", "missing_producer", "Add a Producer credit for this release.", true);
  }
  for (const [cIdx, c] of releaseContributors.entries()) {
    if (!c.name?.trim()) continue;
    if (FORBIDDEN_SYMBOL_REGEX.test(c.name)) {
      addError(`release.contributors[${cIdx}].name`, "forbidden_symbols", "Contributor names cannot contain emojis, \xA9, or \u2122 symbols.");
    }
    if (["songwriter", "composer", "lyricist", "writer"].includes((c.role || "").toLowerCase()) && !isFullLegalName(c.name)) {
      addError(
        `release.contributors[${cIdx}].name`,
        "songwriter_requires_legal_name",
        `${c.role} "${c.name}" must be a full legal name (first and last name, at least 2 letters each).`
      );
    }
  }
  if (!release.cover_art_file_url?.trim()) {
    addError("release.cover_art_file_url", "required_field", "Upload square cover art before submitting.", true);
  }
  for (const issue of validateCoverArtMetadata(release.cover_art_metadata, distributionMode)) {
    if (issue.severity === "error") errors.push(issue);
    else warnings.push(issue);
  }
  if (Array.isArray(release.distribution_store_ids)) {
    if (release.distribution_store_ids.length === 0) {
      addError(
        "release.distribution_store_ids",
        "empty_store_selection",
        "Select at least one streaming store (or choose All Supported Stores).",
        true
      );
    }
    const langLower = (release.metadata_language || release.audio_language || "").toLowerCase();
    if (UGC_RESTRICTED_LANGUAGES.has(langLower) && release.distribution_store_ids.some((id) => UGC_STORE_IDS.has(id))) {
      addError(
        "release.distribution_store_ids",
        "ugc_not_available_for_region",
        "YouTube Content ID and Facebook Rights Manager are not available for releases in this language/region. Deselect those two UGC stores to continue."
      );
    }
  }
  if (!Array.isArray(tracks) || tracks.length === 0) {
    addError("tracks", "required_field", "Add at least one track with audio and songwriter credits.", true);
  } else {
    const releaseType = release.type || (tracks.length === 1 ? "single" : "ep");
    if (releaseType === "single" && tracks.length !== 1) {
      addError("tracks", "single_track_count", "A Single release can only contain 1 track. Switch Release Type to EP or Album for multiple tracks.");
    }
    const seenIsrcs = /* @__PURE__ */ new Set();
    const trackSignatures = /* @__PURE__ */ new Set();
    tracks.forEach((track, idx) => {
      const prefix = `tracks[${idx}]`;
      const tTitle = (track.title || "").trim();
      const tVersion = (track.title_version || "").trim();
      if (!tTitle) {
        addError(`${prefix}.title`, "required_field", `Track ${idx + 1}: Enter a track title.`, true);
      } else {
        if (PLACEHOLDER_TITLE_PATTERNS.some((p) => p.test(tTitle))) {
          addError(`${prefix}.title`, "placeholder_title", `Track ${idx + 1}: "${tTitle}" looks like a placeholder or filename.`);
        }
        if (FORBIDDEN_SYMBOL_REGEX.test(tTitle) || FORBIDDEN_SYMBOL_REGEX.test(tVersion)) {
          addError(`${prefix}.title`, "forbidden_symbols", `Track ${idx + 1}: Title cannot contain emojis, \xA9, or \u2122 symbols.`);
        }
        if (/\b(feat\.?|ft\.?|featuring)\b/i.test(tTitle)) {
          addError(
            `${prefix}.title`,
            "featured_in_title",
            `Track ${idx + 1}: Remove "feat. / ft." from the track title and list featured artists separately.`
          );
        }
        if (`${tTitle}${tVersion ? ` (${tVersion})` : ""}`.length > 150) {
          addWarning(`${prefix}.title`, "title_too_long", `Track ${idx + 1}: Title plus version exceeds 150 characters.`);
        }
      }
      if (releaseType === "single" && idx === 0 && title && tTitle && tTitle !== title) {
        addError(
          `${prefix}.title`,
          "single_title_mismatch",
          "For a Single, the track title must match the release title exactly."
        );
      }
      if (/^cover$/i.test(tVersion)) {
        addError(
          `${prefix}.title_version`,
          "bare_cover_version",
          `Track ${idx + 1}: Do not put "Cover" in the title version. Choose track type "Cover" instead.`
        );
      }
      if (track.track_type && !["original", "cover", "public_domain"].includes(track.track_type)) {
        addError(
          `${prefix}.track_type`,
          "invalid_track_type",
          `Track ${idx + 1}: Track type must be Original, Cover, or Public Domain (put "Remix" in Title Version instead).`
        );
      }
      if (!track.audio_file_url?.trim() || track.audio_file_url.startsWith("blob:")) {
        addError(`${prefix}.audio_file_url`, "required_field", `Track ${idx + 1}: Upload and verify the audio file before submitting.`, true);
      }
      for (const issue of validateAudioMetadata(track.audio_metadata, idx)) {
        if (issue.severity === "error") errors.push(issue);
        else warnings.push(issue);
      }
      if (typeof track.explicit_flag !== "boolean") {
        addError(`${prefix}.explicit_flag`, "required_field", `Track ${idx + 1}: Choose whether this track has explicit lyrics or is clean.`, true);
      }
      if (track.lyrics && FORBIDDEN_SYMBOL_REGEX.test(track.lyrics)) {
        addError(`${prefix}.lyrics`, "forbidden_symbols", `Track ${idx + 1}: Lyrics cannot contain emojis, \xA9, or \u2122 symbols.`);
      }
      if (track.isrc && track.isrc.trim()) {
        const cleanIsrc = track.isrc.replace(/[-\s]/g, "").toUpperCase();
        if (!isValidIsrc(cleanIsrc)) {
          addError(`${prefix}.isrc`, "invalid_isrc", `Track ${idx + 1}: ISRC "${track.isrc}" must follow format CC-XXX-YY-NNNNN (12 characters), or leave blank for auto-assignment.`);
        } else if (seenIsrcs.has(cleanIsrc)) {
          addError(`${prefix}.isrc`, "duplicate_isrc", `Track ${idx + 1}: Two tracks on the same release cannot share ISRC ${cleanIsrc}.`);
        } else {
          seenIsrcs.add(cleanIsrc);
        }
      }
      const writers = Array.isArray(track.writers) ? track.writers.filter((w) => w?.name?.trim()) : [];
      if (writers.length === 0) {
        addError(`${prefix}.writers`, "required_field", `Track ${idx + 1}: Add at least one songwriter with their full legal name (first and last name).`, true);
      } else {
        writers.forEach((w, wIdx) => {
          if (FORBIDDEN_SYMBOL_REGEX.test(w.name)) {
            addError(`${prefix}.writers[${wIdx}].name`, "forbidden_symbols", `Track ${idx + 1}: Songwriter name cannot contain emojis, \xA9, or \u2122.`);
          } else if (!isFullLegalName(w.name)) {
            addError(
              `${prefix}.writers[${wIdx}].name`,
              "writer_full_legal_name_required",
              `Track ${idx + 1}: Songwriter "${w.name}" must include a full legal name (first and last name, at least 2 letters per name\u2014no initials).`
            );
          }
        });
      }
      const tWriters = track.contributors || [];
      tWriters.forEach((c, cIdx) => {
        if (!c.name?.trim()) return;
        if (["songwriter", "composer", "lyricist", "writer"].includes((c.role || "").toLowerCase()) && !isFullLegalName(c.name)) {
          addError(
            `${prefix}.contributors[${cIdx}].name`,
            "contributor_legal_name_required",
            `Track ${idx + 1}: ${c.role} "${c.name}" must be a full legal name (first and last name).`
          );
        }
      });
      const sig = `${tTitle.toLowerCase()}|${tVersion.toLowerCase()}|${(track.primary_artist_name || primaryArtist).toLowerCase()}|${String(track.explicit_flag)}`;
      if (tTitle && trackSignatures.has(sig)) {
        addError(
          `${prefix}.title`,
          "duplicate_track_signature",
          `Track ${idx + 1}: Two tracks cannot have the exact same title, version, artist, and explicit status.`
        );
      } else if (tTitle) {
        trackSignatures.add(sig);
      }
    });
  }
  return {
    valid: errors.length === 0,
    submittable: errors.length === 0,
    errors,
    warnings,
    missingFields: Array.from(new Set(missingFields)),
    schemaSource: schemaResult.source,
    rulesSource: rulesResult.source,
    checkedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}

// server/once/currency.ts
init_runtimeEnv();
var FREECURRENCY_API_URL = "https://api.freecurrencyapi.com/v1/latest?base_currency=ZMW&currencies=USD";
var CACHE_TTL_MS2 = 24 * 60 * 60 * 1e3;
var LENCO_PROCESSING_FEE_RATE = 0.025;
var ZEDBUTE_SINGLE_PRICE_ZMW = 50;
var memoryCache = null;
var lastFetchTimestamp = 0;
function roundCurrency(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
function convertZmwToUsd(amountZmw, zmwToUsdRate) {
  return roundCurrency(amountZmw * zmwToUsdRate);
}
function convertUsdToZmw(amountUsd, zmwToUsdRate) {
  if (zmwToUsdRate <= 0) return 0;
  return roundCurrency(amountUsd / zmwToUsdRate);
}
function readPersistentCachedRate() {
  try {
    const directCache = onceStore.getExchangeRateCache();
    if (directCache && typeof directCache.zmwToUsdRate === "number" && Number.isFinite(directCache.zmwToUsdRate) && directCache.zmwToUsdRate > 0 && directCache.fetchedAt) {
      return directCache;
    }
    const storedSettings = onceStore.getSettings();
    if (typeof storedSettings?.cached_zmw_to_usd_rate === "number" && Number.isFinite(storedSettings.cached_zmw_to_usd_rate) && storedSettings.cached_zmw_to_usd_rate > 0 && storedSettings.exchange_rate_updated_at) {
      const zmwToUsdRate = storedSettings.cached_zmw_to_usd_rate;
      return {
        baseCurrency: "ZMW",
        targetCurrency: "USD",
        zmwToUsdRate,
        usdToZmwRate: typeof storedSettings.cached_usd_to_zmw_rate === "number" && storedSettings.cached_usd_to_zmw_rate > 0 ? storedSettings.cached_usd_to_zmw_rate : Number((1 / zmwToUsdRate).toFixed(6)),
        rateDate: storedSettings.exchange_rate_date || storedSettings.exchange_rate_updated_at.slice(0, 10),
        fetchedAt: storedSettings.exchange_rate_updated_at,
        source: "freecurrencyapi_cache",
        isStale: false
      };
    }
  } catch {
  }
  return null;
}
function resolveStaleFallback(reason) {
  const cached = memoryCache || readPersistentCachedRate();
  if (cached && cached.zmwToUsdRate > 0) {
    const staleSnapshot = {
      ...cached,
      source: "freecurrencyapi_stale_cache",
      isStale: true,
      staleReason: reason
    };
    memoryCache = staleSnapshot;
    return { available: true, ...staleSnapshot };
  }
  return {
    available: false,
    baseCurrency: "ZMW",
    targetCurrency: "USD",
    zmwToUsdRate: null,
    usdToZmwRate: null,
    rateDate: null,
    fetchedAt: null,
    source: "unavailable",
    isStale: false,
    staleReason: reason
  };
}
async function getZmwUsdExchangeRate(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && memoryCache && !memoryCache.isStale && now - lastFetchTimestamp < CACHE_TTL_MS2) {
    return {
      available: true,
      ...memoryCache,
      source: "freecurrencyapi_cache",
      isStale: false,
      staleReason: void 0
    };
  }
  if (!forceRefresh) {
    const persistent = readPersistentCachedRate();
    if (persistent && !persistent.isStale) {
      const fetchedTime = new Date(persistent.fetchedAt).getTime();
      if (!Number.isNaN(fetchedTime) && now - fetchedTime < CACHE_TTL_MS2) {
        memoryCache = {
          ...persistent,
          source: "freecurrencyapi_cache",
          isStale: false,
          staleReason: void 0
        };
        lastFetchTimestamp = fetchedTime;
        return { available: true, ...memoryCache };
      }
    }
  }
  const apiKey = getEnvVar("FREECURRENCY_API_KEY");
  if (!apiKey) {
    return resolveStaleFallback(
      "FREECURRENCY_API_KEY is not configured on the server. No silent fallback rate is assumed."
    );
  }
  try {
    const res = await fetch(FREECURRENCY_API_URL, {
      method: "GET",
      headers: {
        apikey: apiKey,
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(5e3)
    });
    if (!res.ok) {
      return resolveStaleFallback(
        `Freecurrencyapi returned HTTP ${res.status}. Using last cached rate if available.`
      );
    }
    const payload = await res.json();
    const rawUsdRate = payload?.data?.USD;
    if (typeof rawUsdRate !== "number" || !Number.isFinite(rawUsdRate) || rawUsdRate <= 0) {
      return resolveStaleFallback(
        "Freecurrencyapi response did not include a valid positive ZMW -> USD rate."
      );
    }
    const nowIso = new Date(now).toISOString();
    const zmwToUsdRate = Number(rawUsdRate.toFixed(8));
    const usdToZmwRate = Number((1 / zmwToUsdRate).toFixed(6));
    const freshSnapshot = {
      baseCurrency: "ZMW",
      targetCurrency: "USD",
      zmwToUsdRate,
      usdToZmwRate,
      rateDate: nowIso.slice(0, 10),
      fetchedAt: nowIso,
      source: "freecurrencyapi_live",
      isStale: false
    };
    memoryCache = freshSnapshot;
    lastFetchTimestamp = now;
    try {
      onceStore.setExchangeRateCache(freshSnapshot);
    } catch {
    }
    return { available: true, ...freshSnapshot };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Network error reaching Freecurrencyapi";
    return resolveStaleFallback(
      `Freecurrencyapi unavailable (${message}). Using last cached rate if available.`
    );
  }
}
function resolveReleaseZmwPrice(release) {
  if (typeof release.amount_zmw === "number" && Number.isFinite(release.amount_zmw) && release.amount_zmw > 0) {
    return roundCurrency(release.amount_zmw);
  }
  const type = (release.release_type || "single").toLowerCase();
  if (type === "album") return 500;
  if (type === "ep") return 200;
  return ZEDBUTE_SINGLE_PRICE_ZMW;
}
async function recordFinancialTransactionSnapshot(params) {
  const rateResult = await getZmwUsdExchangeRate();
  const amountZmw = roundCurrency(params.amountZmw);
  const processingFeeZmw = typeof params.processingFeeZmw === "number" && Number.isFinite(params.processingFeeZmw) ? roundCurrency(params.processingFeeZmw) : roundCurrency(amountZmw * LENCO_PROCESSING_FEE_RATE);
  const onceExpenseUsd = typeof params.onceExpenseUsd === "number" && Number.isFinite(params.onceExpenseUsd) ? roundCurrency(params.onceExpenseUsd) : 0;
  let amountUsd = null;
  let processingFeeUsd = null;
  let onceExpenseZmw = null;
  let netProfitZmw = null;
  let netProfitUsd = null;
  if (rateResult.available) {
    amountUsd = convertZmwToUsd(amountZmw, rateResult.zmwToUsdRate);
    processingFeeUsd = convertZmwToUsd(processingFeeZmw, rateResult.zmwToUsdRate);
    onceExpenseZmw = convertUsdToZmw(onceExpenseUsd, rateResult.zmwToUsdRate);
    netProfitZmw = roundCurrency(amountZmw - processingFeeZmw - onceExpenseZmw);
    netProfitUsd = roundCurrency(amountUsd - processingFeeUsd - onceExpenseUsd);
  }
  return onceStore.upsertFinancialTransaction({
    transaction_id: params.transactionId,
    user_id: params.userId,
    release_id: params.releaseId ?? null,
    once_release_id: params.onceReleaseId ?? null,
    title: params.title,
    payment_type: params.paymentType,
    payment_gateway: params.paymentGateway || "lenco",
    payment_status: params.paymentStatus || "verified",
    amount_zmw: amountZmw,
    amount_usd: amountUsd,
    zmw_to_usd_rate: rateResult.available ? rateResult.zmwToUsdRate : null,
    usd_to_zmw_rate: rateResult.available ? rateResult.usdToZmwRate : null,
    exchange_rate_date: rateResult.available ? rateResult.rateDate : null,
    exchange_rate_fetched_at: rateResult.available ? rateResult.fetchedAt : null,
    exchange_rate_source: rateResult.source,
    exchange_rate_is_stale: rateResult.isStale,
    processing_fee_zmw: processingFeeZmw,
    processing_fee_usd: processingFeeUsd,
    once_expense_usd: onceExpenseUsd,
    once_expense_zmw: onceExpenseZmw,
    net_profit_zmw: netProfitZmw,
    net_profit_usd: netProfitUsd,
    created_at: params.createdAt
  });
}
function getMonthKey(dateStr) {
  const d = new Date(dateStr || (/* @__PURE__ */ new Date()).toISOString());
  if (Number.isNaN(d.getTime())) return "Recent";
  return `${d.toLocaleString("en-US", { month: "short", timeZone: "UTC" })} ${d.getUTCFullYear()}`;
}
async function calculateZedbuteFinancialSummary(releases, creditBalance, recordedTransactions = [], forceRefreshRate = false) {
  const ex = await getZmwUsdExchangeRate(forceRefreshRate);
  const ledgerRows = [...recordedTransactions];
  const trackedReleaseIds = /* @__PURE__ */ new Set();
  const trackedOnceIds = /* @__PURE__ */ new Set();
  for (const tx of recordedTransactions) {
    if (tx.release_id) trackedReleaseIds.add(tx.release_id);
    if (tx.once_release_id) trackedOnceIds.add(tx.once_release_id);
  }
  for (const r of releases) {
    const status = (r.status || "").toLowerCase();
    if (status === "draft" || status === "unpaid") continue;
    const alreadyTracked = r.id && trackedReleaseIds.has(r.id) || r.release_id && trackedReleaseIds.has(r.release_id) || r.once_release_id && trackedOnceIds.has(r.once_release_id);
    if (alreadyTracked) continue;
    const amountZmw = resolveReleaseZmwPrice(r);
    const processingFeeZmw = typeof r.processing_fee_zmw === "number" && Number.isFinite(r.processing_fee_zmw) ? roundCurrency(r.processing_fee_zmw) : roundCurrency(amountZmw * LENCO_PROCESSING_FEE_RATE);
    const debited = r.credits_debited ?? r.credit_cost ?? (r.is_ai_detected ? 2 : 1);
    const onceExpenseUsd = roundCurrency(Number(debited) || 0);
    const snap = r.exchange_rate_snapshot;
    const rate = snap && typeof snap.zmwToUsdRate === "number" && snap.zmwToUsdRate > 0 ? snap.zmwToUsdRate : ex.available ? ex.zmwToUsdRate : null;
    const usdToZmw = snap && typeof snap.usdToZmwRate === "number" && snap.usdToZmwRate > 0 ? snap.usdToZmwRate : ex.available ? ex.usdToZmwRate : null;
    const amountUsd = rate !== null ? convertZmwToUsd(amountZmw, rate) : null;
    const processingFeeUsd = rate !== null ? convertZmwToUsd(processingFeeZmw, rate) : null;
    const onceExpenseZmw = rate !== null ? convertUsdToZmw(onceExpenseUsd, rate) : null;
    const netProfitZmw = onceExpenseZmw !== null ? roundCurrency(amountZmw - processingFeeZmw - onceExpenseZmw) : null;
    const netProfitUsd = amountUsd !== null && processingFeeUsd !== null ? roundCurrency(amountUsd - processingFeeUsd - onceExpenseUsd) : null;
    ledgerRows.push({
      id: r.id || `rel_${ledgerRows.length + 1}`,
      transaction_id: r.once_release_id || r.release_id || r.id || `rel_${ledgerRows.length + 1}`,
      user_id: r.user_id || "",
      release_id: r.release_id || r.id || null,
      once_release_id: r.once_release_id || null,
      title: r.title || "Music Release",
      payment_type: (r.release_type || "single").toLowerCase(),
      payment_gateway: "lenco",
      payment_status: "verified",
      amount_zmw: amountZmw,
      amount_usd: amountUsd,
      zmw_to_usd_rate: rate,
      usd_to_zmw_rate: usdToZmw,
      exchange_rate_date: snap?.rateDate ?? (ex.available ? ex.rateDate : null),
      exchange_rate_fetched_at: snap?.fetchedAt ?? (ex.available ? ex.fetchedAt : null),
      exchange_rate_source: snap?.source ?? ex.source,
      exchange_rate_is_stale: snap ? snap.isStale : ex.isStale,
      processing_fee_zmw: processingFeeZmw,
      processing_fee_usd: processingFeeUsd,
      once_expense_usd: onceExpenseUsd,
      once_expense_zmw: onceExpenseZmw,
      net_profit_zmw: netProfitZmw,
      net_profit_usd: netProfitUsd,
      created_at: r.submitted_at || r.created_at || (/* @__PURE__ */ new Date()).toISOString(),
      updated_at: r.updated_at || r.submitted_at || r.created_at || (/* @__PURE__ */ new Date()).toISOString()
    });
  }
  let totalRevenueZmw = 0;
  let totalRevenueUsd = 0;
  let actualOnceExpensesUsd = 0;
  let actualOnceExpensesZmw = 0;
  let lencoFeesZmw = 0;
  let lencoFeesUsd = 0;
  let netProfitZmwTotal = 0;
  let netProfitUsdTotal = 0;
  let unconvertedTransactionsCount = 0;
  let anyRowUsedStaleRate = ex.isStale;
  const monthlyMap = /* @__PURE__ */ new Map();
  for (const row of ledgerRows) {
    totalRevenueZmw += row.amount_zmw;
    lencoFeesZmw += row.processing_fee_zmw;
    actualOnceExpensesUsd += row.once_expense_usd;
    if (row.exchange_rate_is_stale) {
      anyRowUsedStaleRate = true;
    }
    const rowHasUsd = row.amount_usd !== null && row.processing_fee_usd !== null && row.once_expense_zmw !== null && row.net_profit_zmw !== null && row.net_profit_usd !== null;
    if (rowHasUsd) {
      totalRevenueUsd += row.amount_usd;
      lencoFeesUsd += row.processing_fee_usd;
      actualOnceExpensesZmw += row.once_expense_zmw;
      netProfitZmwTotal += row.net_profit_zmw;
      netProfitUsdTotal += row.net_profit_usd;
    } else {
      unconvertedTransactionsCount++;
    }
    const monthKey = getMonthKey(row.created_at);
    let m = monthlyMap.get(monthKey);
    if (!m) {
      m = {
        monthKey,
        revenueZmw: 0,
        estimatedUsd: 0,
        onceExpensesUsd: 0,
        processingFeesZmw: 0,
        processingFeesUsd: 0,
        netProfitZmw: 0,
        netProfitUsd: 0,
        hasUnconverted: false
      };
      monthlyMap.set(monthKey, m);
    }
    m.revenueZmw += row.amount_zmw;
    m.processingFeesZmw += row.processing_fee_zmw;
    m.onceExpensesUsd += row.once_expense_usd;
    if (rowHasUsd) {
      m.estimatedUsd += row.amount_usd;
      m.processingFeesUsd += row.processing_fee_usd;
      m.netProfitZmw += row.net_profit_zmw;
      m.netProfitUsd += row.net_profit_usd;
    } else {
      m.hasUnconverted = true;
    }
  }
  const monthlyTrends = Array.from(monthlyMap.values()).map((m) => ({
    month: m.monthKey,
    revenueZmw: roundCurrency(m.revenueZmw),
    estimatedUsd: m.hasUnconverted ? null : roundCurrency(m.estimatedUsd),
    onceExpensesUsd: roundCurrency(m.onceExpensesUsd),
    processingFeesZmw: roundCurrency(m.processingFeesZmw),
    processingFeesUsd: m.hasUnconverted ? null : roundCurrency(m.processingFeesUsd),
    netProfitZmw: m.hasUnconverted ? null : roundCurrency(m.netProfitZmw),
    netProfitUsd: m.hasUnconverted ? null : roundCurrency(m.netProfitUsd)
  }));
  const hasMissingRateData = unconvertedTransactionsCount > 0;
  const remainingOnceCredits = creditBalance !== null && !Number.isNaN(creditBalance) ? creditBalance : null;
  const lowCreditWarning = remainingOnceCredits !== null && remainingOnceCredits < 10;
  const recentTransactions = [...ledgerRows].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 25);
  return {
    totalRevenueZmw: roundCurrency(totalRevenueZmw),
    estimatedUsdEquivalent: hasMissingRateData ? null : roundCurrency(totalRevenueUsd),
    zmwToUsdRate: ex.available ? ex.zmwToUsdRate : null,
    exchangeRateUsed: ex.available ? ex.usdToZmwRate : null,
    exchangeRateDate: ex.available ? ex.rateDate : null,
    exchangeRateFetchedAt: ex.available ? ex.fetchedAt : null,
    exchangeRateSource: ex.source,
    isStale: anyRowUsedStaleRate,
    rateUnavailable: !ex.available || hasMissingRateData,
    staleReason: ex.staleReason || null,
    actualOnceExpensesUsd: roundCurrency(actualOnceExpensesUsd),
    actualOnceExpensesZmw: hasMissingRateData ? null : roundCurrency(actualOnceExpensesZmw),
    lencoFeesZmw: roundCurrency(lencoFeesZmw),
    lencoFeesUsd: hasMissingRateData ? null : roundCurrency(lencoFeesUsd),
    netProfitZmw: hasMissingRateData ? null : roundCurrency(netProfitZmwTotal),
    netProfitUsd: hasMissingRateData ? null : roundCurrency(netProfitUsdTotal),
    remainingOnceCredits,
    lowCreditWarning,
    transactionsCount: ledgerRows.length,
    unconvertedTransactionsCount,
    recentTransactions,
    monthlyTrends
  };
}

// server/once/routes.ts
var activeUploadSessions = /* @__PURE__ */ new Map();
function cleanupOldUploadSessions() {
  const cutoff = Date.now() - 2 * 60 * 60 * 1e3;
  for (const [k, v] of activeUploadSessions.entries()) {
    if (v.createdAt < cutoff) activeUploadSessions.delete(k);
  }
}
function isPublicHttpsUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host.startsWith("10.") || host.startsWith("192.168.") || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) || host.endsWith(".local")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
async function resolveOptionalTokenFromReq(req) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const jwt = authHeader.slice(7).trim();
    if (jwt.startsWith("once_")) return jwt;
  }
  return getEnvVar("ONCE_ACCESS_TOKEN") || void 0;
}
var onceEdgeRouter = new EdgeRouter();
var onceRouter = onceEdgeRouter.middleware();
onceEdgeRouter.get("/status", async (_req, res) => {
  try {
    const onceToken = getEnvVar("ONCE_ACCESS_TOKEN");
    const onceClientId = getEnvVar("ONCE_CLIENT_ID");
    const configured = Boolean(onceToken || onceClientId);
    let apiStatus = null;
    let credits = null;
    try {
      apiStatus = await onceClient.getStatus();
    } catch (e) {
      apiStatus = { error: e.message };
    }
    if (onceToken) {
      try {
        credits = await onceClient.getCredits();
      } catch (e) {
        credits = { error: e.message };
      }
    }
    const settings = onceStore.getSettings();
    const metrics = onceStore.getMetrics();
    res.json({
      configured,
      hasLiveToken: Boolean(onceToken),
      webhookSecretConfigured: Boolean(getEnvVar("ONCE_WEBHOOK_SECRET")),
      partnerClientId: onceClientId ? `${onceClientId.substring(0, 4)}...` : null,
      provenanceTag: getEnvVar("ONCE_PROVENANCE_TAG") || "ZEDBUTE",
      apiStatus,
      credits,
      settings,
      metrics
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
onceEdgeRouter.get("/metadata-rules", async (_req, res) => {
  try {
    const rules = await getOnceMetadataRulesWithCache();
    res.json({
      ...rules,
      audioRequirements: ONCE_AUDIO_REQUIREMENTS,
      coverArtRequirements: ONCE_COVER_ART_REQUIREMENTS
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});
onceEdgeRouter.get("/distribution-stores", async (_req, res) => {
  try {
    const stores = await onceClient.getDistributionStores();
    res.json(stores);
  } catch {
    res.json(ONCE_FALLBACK_STORES);
  }
});
onceEdgeRouter.get("/language-script-codes", async (req, res) => {
  try {
    const token = await resolveOptionalTokenFromReq(req);
    const codes = await onceClient.getLanguageScriptCodes(token);
    res.json(codes);
  } catch {
    res.json([
      { code: "en-Latn", language: "en", script: "Latn" },
      { code: "fr-Latn", language: "fr", script: "Latn" },
      { code: "es-Latn", language: "es", script: "Latn" },
      { code: "pt-Latn", language: "pt", script: "Latn" },
      { code: "ja-Kana", language: "ja", script: "Kana" },
      { code: "ja-Latn", language: "ja", script: "Latn" },
      { code: "ko-Hang", language: "ko", script: "Hang" },
      { code: "zh-Hans", language: "zh", script: "Hans" }
    ]);
  }
});
onceEdgeRouter.get("/release-schema", async (req, res) => {
  try {
    const token = await resolveOptionalTokenFromReq(req);
    const { schema, source } = await getOnceReleaseSchemaWithCache(token);
    res.json({ ...schema, source });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});
onceEdgeRouter.post("/auth/setup-account", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const { email, name, password } = req.body;
    const targetEmail = email || authUser.email;
    if (!targetEmail) {
      return res.status(400).json({ error: "Email is required" });
    }
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = generateCodeChallenge(codeVerifier);
    const response = await onceClient.createPartnerAccount({
      email: targetEmail,
      name,
      password,
      code_challenge: codeChallenge,
      code_challenge_method: "S256"
    });
    const authCode = response.authorization_code || response.code;
    if (!authCode) {
      return res.status(502).json({ error: "Distribution provider did not return an authorization code" });
    }
    const tokenResponse = await onceClient.exchangeToken({
      code: authCode,
      code_verifier: codeVerifier
    });
    const encryptedAccess = encryptToken(tokenResponse.access_token);
    const encryptedRefresh = tokenResponse.refresh_token ? encryptToken(tokenResponse.refresh_token) : void 0;
    const expiresAt = tokenResponse.expires_in ? new Date(Date.now() + tokenResponse.expires_in * 1e3).toISOString() : void 0;
    onceStore.saveAccount(authUser.id, {
      onceAccountId: response.account_id,
      encryptedAccessToken: encryptedAccess,
      encryptedRefreshToken: encryptedRefresh,
      tokenExpiresAt: expiresAt
    });
    onceStore.logAudit({
      actor_user_id: authUser.id,
      actor_email: authUser.email,
      actor_role: authUser.isAdmin ? "admin" : "artist",
      action: "once_account_connected",
      status: "success",
      summary: `Distribution partner account provisioned for ${targetEmail}`,
      details: { onceAccountId: response.account_id }
    });
    res.json({
      success: true,
      message: "Distribution account created and authorized successfully",
      accountId: response.account_id,
      expiresAt
    });
  } catch (err) {
    console.error("[ONCE Auth Setup] Error:", err);
    res.status(err.status || 500).json({
      error: err.message || "Failed to setup distribution account",
      code: err.code,
      type: err.type
    });
  }
});
onceEdgeRouter.post("/auth/authorize", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const { email, password } = req.body;
    const targetEmail = email || authUser.email;
    if (!targetEmail) {
      return res.status(400).json({ error: "Email is required" });
    }
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = generateCodeChallenge(codeVerifier);
    const authResult = await onceClient.authorizePartnerAccount({
      email: targetEmail,
      password,
      code_challenge: codeChallenge,
      code_challenge_method: "S256"
    });
    const authCode = authResult.authorization_code || authResult.code;
    if (!authCode) {
      return res.status(502).json({ error: "Distribution provider did not return an authorization code" });
    }
    const tokenResponse = await onceClient.exchangeToken({
      code: authCode,
      code_verifier: codeVerifier
    });
    const encryptedAccess = encryptToken(tokenResponse.access_token);
    const encryptedRefresh = tokenResponse.refresh_token ? encryptToken(tokenResponse.refresh_token) : void 0;
    const expiresAt = tokenResponse.expires_in ? new Date(Date.now() + tokenResponse.expires_in * 1e3).toISOString() : void 0;
    onceStore.saveAccount(authUser.id, {
      encryptedAccessToken: encryptedAccess,
      encryptedRefreshToken: encryptedRefresh,
      tokenExpiresAt: expiresAt
    });
    res.json({
      success: true,
      message: "Distribution authorization successful",
      expiresAt
    });
  } catch (err) {
    console.error("[ONCE Authorize] Error:", err);
    res.status(err.status || 500).json({
      error: err.message || "Failed to authorize distribution account",
      code: err.code,
      type: err.type
    });
  }
});
onceEdgeRouter.post("/upload/file", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const { token } = await resolveOnceTokenForUser(authUser.id);
    if (!token) {
      return res.status(412).json({
        code: "once_token_missing",
        error: "Distribution service access token is not configured on the server."
      });
    }
    const type = req.body.type || "coverArt";
    if (req.file) {
      const result2 = await onceClient.uploadFileBase64(
        {
          type,
          file_name: req.file.originalname,
          data_base64: req.file.buffer.toString("base64"),
          mime_type: req.file.mimetype
        },
        token
      );
      onceStore.logAudit({
        actor_user_id: authUser.id,
        actor_email: authUser.email,
        actor_role: authUser.isAdmin ? "admin" : "artist",
        action: "asset_uploaded",
        status: "success",
        summary: `Uploaded ${type} asset (${req.file.originalname})`,
        details: { type, fileName: req.file.originalname, fileUrl: result2.fileUrl }
      });
      return res.json(result2);
    }
    const { file_name, data_base64, mime_type } = req.body;
    if (!file_name || !data_base64) {
      return res.status(400).json({ error: "file_name and data_base64 are required" });
    }
    const result = await onceClient.uploadFileBase64(
      { type, file_name, data_base64, mime_type },
      token
    );
    res.json(result);
  } catch (err) {
    console.error("[ONCE File Upload] Error:", err);
    res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
}, { fileField: "file" });
onceEdgeRouter.post("/upload/from-url", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const { token } = await resolveOnceTokenForUser(authUser.id);
    if (!token) {
      return res.status(412).json({
        code: "once_token_missing",
        error: "Distribution service access token is not configured on the server."
      });
    }
    const { url, file_name, type } = req.body;
    if (!url || !file_name) {
      return res.status(400).json({ error: "url and file_name are required" });
    }
    if (!isPublicHttpsUrl(url)) {
      return res.status(400).json({ error: "url must be a publicly accessible https:// URL" });
    }
    const result = await onceClient.importFileFromUrl(
      {
        type: type || "audio",
        url,
        file_name
      },
      token
    );
    onceStore.logAudit({
      actor_user_id: authUser.id,
      actor_email: authUser.email,
      actor_role: authUser.isAdmin ? "admin" : "artist",
      action: "asset_imported_from_url",
      status: "success",
      summary: `Imported ${type || "audio"} asset (${file_name})`,
      details: { fileUrl: result.fileUrl }
    });
    res.json(result);
  } catch (err) {
    console.error("[ONCE URL Import] Error:", err);
    res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});
onceEdgeRouter.post("/upload/session", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    cleanupOldUploadSessions();
    const { token } = await resolveOnceTokenForUser(authUser.id);
    if (!token) {
      return res.status(412).json({
        code: "once_token_missing",
        error: "Distribution service access token is not configured on the server for chunked uploads."
      });
    }
    const { file_name, file_size, file_type, type, audio_metadata, cover_art_metadata } = req.body;
    if (!file_name || !file_size) {
      return res.status(400).json({ error: "file_name and file_size are required" });
    }
    const assetType = type === "coverArt" ? "coverArt" : "audio";
    const sizeBytes = Number(file_size);
    if (assetType === "audio") {
      if (sizeBytes > ONCE_AUDIO_REQUIREMENTS.maxFileSizeBytes) {
        return res.status(422).json({
          code: "audio_file_too_large",
          error: "Audio file exceeds the 1 GB maximum limit."
        });
      }
      const issues = validateAudioMetadata(audio_metadata, 0).filter((i) => i.severity === "error");
      if (issues.length > 0) {
        return res.status(422).json({
          code: issues[0].code,
          error: issues[0].message,
          details: issues
        });
      }
    } else {
      if (sizeBytes > ONCE_COVER_ART_REQUIREMENTS.maxFileSizeBytes) {
        return res.status(422).json({
          code: "cover_file_too_large",
          error: "Cover art exceeds the 50 MB maximum limit."
        });
      }
      const issues = validateCoverArtMetadata(cover_art_metadata).filter((i) => i.severity === "error");
      if (issues.length > 0) {
        return res.status(422).json({
          code: issues[0].code,
          error: issues[0].message,
          details: issues
        });
      }
    }
    const session = await onceClient.createChunkedUploadSession(
      {
        file_name,
        file_size: sizeBytes,
        file_type: file_type || (assetType === "audio" ? "audio/wav" : "image/jpeg"),
        type: assetType
      },
      token
    );
    activeUploadSessions.set(session.session_id, {
      sessionId: session.session_id,
      userId: authUser.id,
      uploadToken: session.upload_token,
      uploadHeaderName: session.upload_header_name || "x-mcp-upload-token",
      chunkEndpoint: session.chunk_endpoint,
      completeEndpoint: session.complete_endpoint,
      fileName: file_name,
      fileType: file_type || (assetType === "audio" ? "audio/wav" : "image/jpeg"),
      type: assetType,
      createdAt: Date.now()
    });
    res.json({
      session_id: session.session_id,
      recommended_chunk_bytes: session.recommended_chunk_bytes || session.chunk_size || ONCE_AUDIO_REQUIREMENTS.recommendedChunkBytes,
      max_chunk_bytes: session.max_chunk_bytes || 6 * 1024 * 1024,
      total_chunks: session.total_chunks
    });
  } catch (err) {
    console.error("[ONCE Chunked Session] Error:", err);
    res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});
onceEdgeRouter.post("/upload/chunk", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const sessionId = String(req.body?.sessionId || req.headers["x-session-id"] || "");
    const chunkIndex = Number(req.body?.chunkIndex ?? req.headers["x-chunk-index"]);
    const session = activeUploadSessions.get(sessionId);
    if (!session || session.userId !== authUser.id) {
      return res.status(404).json({
        code: "upload_session_not_found",
        error: "Upload session not found or expired."
      });
    }
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
      return res.status(400).json({ error: "Valid chunkIndex is required" });
    }
    if (!req.file?.buffer) {
      return res.status(400).json({ error: "Chunk binary payload is required" });
    }
    if (session.fallbackMode) {
      session.chunks = session.chunks || /* @__PURE__ */ new Map();
      session.chunks.set(chunkIndex, req.file.buffer);
      return res.json({ ok: true, chunkIndex, fallback: true });
    }
    try {
      const result = await onceClient.uploadChunkRaw({
        chunkEndpoint: session.chunkEndpoint,
        uploadHeaderName: session.uploadHeaderName,
        uploadToken: session.uploadToken,
        sessionId: session.sessionId,
        chunkIndex,
        type: session.type,
        chunkBuffer: req.file.buffer
      });
      res.json({ ok: true, chunkIndex, result });
    } catch (chunkErr) {
      if (!getR2Config().ok) {
        activeUploadSessions.delete(sessionId);
        return res.status(chunkErr?.status || 502).json({
          code: chunkErr?.code || "chunk_upload_failed",
          error: chunkErr?.message || "Chunk upload failed."
        });
      }
      session.fallbackMode = true;
      session.chunks = session.chunks || /* @__PURE__ */ new Map();
      session.chunks.set(chunkIndex, req.file.buffer);
      res.json({ ok: true, chunkIndex, fallback: true });
    }
  } catch (err) {
    console.warn("[Upload Chunk] Error:", err?.message || err);
    res.status(err.status || 500).json({ error: err?.message || "Chunk upload failed", code: err?.code });
  }
}, { fileField: "chunk" });
onceEdgeRouter.post("/upload/complete", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const sessionId = String(req.body?.sessionId || "");
  const session = activeUploadSessions.get(sessionId);
  if (!session || session.userId !== authUser.id) {
    return res.status(404).json({
      code: "upload_session_not_found",
      error: "Upload session not found or expired."
    });
  }
  try {
    if (session.fallbackMode || session.chunks) {
      const sortedChunks = [];
      if (session.chunks) {
        const keys = Array.from(session.chunks.keys()).sort((a, b) => a - b);
        for (const k of keys) {
          const buf = session.chunks.get(k);
          if (buf) sortedChunks.push(buf);
        }
      }
      const combined = Buffer.concat(sortedChunks);
      const bucket = session.type === "coverArt" ? "cover-art" : "audio-files";
      const uploaded = await uploadBufferToR2({
        userId: authUser.id,
        folder: bucket,
        fileName: session.fileName,
        contentType: session.fileType || (bucket === "cover-art" ? "image/jpeg" : "audio/wav"),
        body: combined
      });
      if (!uploaded) {
        return res.status(503).json({
          code: "r2_not_configured",
          error: "Cloud storage is not configured to complete this upload."
        });
      }
      return res.json({
        fileUrl: uploaded.publicUrl,
        fileName: session.fileName,
        type: session.type,
        verified: true
      });
    }
    const completed = await onceClient.completeChunkedUpload({
      completeEndpoint: session.completeEndpoint,
      uploadHeaderName: session.uploadHeaderName,
      uploadToken: session.uploadToken,
      sessionId: session.sessionId,
      fileName: session.fileName,
      fileType: session.fileType,
      type: session.type
    });
    res.json({ ...completed, verified: Boolean(completed.fileUrl) });
  } catch (err) {
    console.warn("[Upload Complete] Error:", err?.message || err);
    res.status(err?.status || 502).json({
      code: err?.code || "upload_complete_failed",
      error: err?.message || "Failed to complete upload."
    });
  } finally {
    activeUploadSessions.delete(sessionId);
  }
});
onceEdgeRouter.post("/audio/ai-detection", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const { token } = await resolveOnceTokenForUser(authUser.id);
    if (!token) {
      return res.status(412).json({ code: "once_token_missing", error: "Distribution service access token is not configured." });
    }
    const { file_url, file_name, release_id, track_index } = req.body;
    if (!file_url) {
      return res.status(400).json({ error: "file_url is required" });
    }
    const result = await onceClient.runAIDetection(
      { file_url, file_name, release_id, track_index },
      token
    );
    const creditCost = result.containsAi ? 2 : 1;
    res.json({
      ...result,
      creditCost,
      status: result.containsAi ? "ai_detected" : "human_made"
    });
  } catch (err) {
    console.error("[ONCE AI Detection] Error:", err);
    res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});
onceEdgeRouter.post("/audio/acr-check", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const { token } = await resolveOnceTokenForUser(authUser.id);
    if (!token) {
      return res.status(412).json({ code: "once_token_missing", error: "Distribution service access token is not configured." });
    }
    const { file_url, file_name } = req.body;
    if (!file_url) {
      return res.status(400).json({ error: "file_url is required" });
    }
    const result = await onceClient.runACRCheck({ file_url, file_name }, token);
    res.json(result);
  } catch (err) {
    console.error("[ONCE ACR Check] Error:", err);
    res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});
onceEdgeRouter.post("/releases/validate", async (req, res) => {
  try {
    const token = await resolveOptionalTokenFromReq(req);
    const { release, tracks, distributionMode } = req.body;
    const report = await validateReleaseSubmission({
      release,
      tracks,
      distributionMode: distributionMode || "once_api",
      token
    });
    res.json(report);
  } catch (err) {
    console.error("[ONCE Validate] Error:", err);
    res.status(500).json({ error: err.message || "Validation check failed" });
  }
});
onceEdgeRouter.get("/drafts", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const owned = await getUserOwnedReleases(authUser);
    const drafts = owned.filter((r) => ["draft", "pending_submission", "failed", "rejected"].includes(r.status));
    res.json(drafts);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
onceEdgeRouter.get("/drafts/:id", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const id = String(req.params.id || "");
    const local = onceStore.getRelease(id);
    if (local) {
      if (local.user_id !== authUser.id && !authUser.isAdmin) {
        return res.status(403).json({ error: "You do not have permission to access this draft" });
      }
      return res.json(local);
    }
    const verified = await getVerifiedOwnedRelease(id, authUser);
    if ("error" in verified) {
      return res.status(verified.status).json({ error: verified.error });
    }
    res.json(verified.release);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
onceEdgeRouter.delete("/drafts/:id", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const id = String(req.params.id || "");
  const deleted = onceStore.deleteDraft(id, authUser.id);
  if (!deleted) {
    return res.status(404).json({ error: "Draft not found or cannot be deleted after submission" });
  }
  onceStore.logAudit({
    actor_user_id: authUser.id,
    actor_email: authUser.email,
    actor_role: authUser.isAdmin ? "admin" : "artist",
    action: "draft_deleted",
    release_id: id,
    status: "info",
    summary: `Deleted draft ${id}`,
    details: {}
  });
  res.json({ success: true });
});
onceEdgeRouter.post("/drafts", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const draftPayload = req.body;
    const { token } = await resolveOnceTokenForUser(authUser.id);
    const existingLocal = draftPayload.local_release_id ? onceStore.getRelease(draftPayload.local_release_id) : null;
    if (existingLocal && existingLocal.user_id !== authUser.id && !authUser.isAdmin) {
      return res.status(403).json({ error: "Cannot edit another user's draft" });
    }
    let onceDraftResult = null;
    let onceDraftError = null;
    if (token && draftPayload.release?.title) {
      try {
        const cleanRelease = { ...draftPayload.release };
        delete cleanRelease.cover_art_metadata;
        delete cleanRelease.description;
        onceDraftResult = await onceClient.saveDraft(
          {
            release: cleanRelease,
            tracks: (draftPayload.tracks || []).map((t) => {
              const copy = { ...t };
              delete copy.audio_metadata;
              return copy;
            }),
            mode: draftPayload.mode || "delta",
            release_id: existingLocal?.once_draft_id || draftPayload.once_draft_id || draftPayload.release_id,
            conversation_id: draftPayload.conversation_id
          },
          token
        );
      } catch (err) {
        onceDraftError = err?.message || "Failed to sync draft with distribution service";
      }
    }
    const releaseTitle = draftPayload.release?.title?.trim() || existingLocal?.title || "Untitled Draft";
    const primaryArtist = draftPayload.release?.primary_artist_name?.trim() || existingLocal?.primary_artist || "Draft Artist";
    const tracks = Array.isArray(draftPayload.tracks) ? draftPayload.tracks : [];
    const firstAudio = tracks[0]?.audio_file_url || existingLocal?.audio_url;
    const mergedMetadata = {
      ...existingLocal?.metadata || {},
      release: draftPayload.release || existingLocal?.metadata?.release || {},
      tracks,
      distributionMode: draftPayload.distribution_mode || existingLocal?.metadata?.distributionMode || "once_api",
      wizardState: draftPayload.wizard_state || existingLocal?.metadata?.wizardState || {},
      onceDraftError,
      onceDraftWarnings: onceDraftResult?.submissionWarnings || []
    };
    let savedRecord;
    if (existingLocal) {
      savedRecord = onceStore.updateRelease(existingLocal.id, {
        title: releaseTitle,
        primary_artist: primaryArtist,
        release_type: draftPayload.release?.type || existingLocal.release_type || "single",
        cover_art_url: draftPayload.release?.cover_art_file_url || existingLocal.cover_art_url,
        audio_url: firstAudio,
        once_draft_id: onceDraftResult?.releaseId || existingLocal.once_draft_id,
        distribution_store_ids: Array.isArray(draftPayload.release?.distribution_store_ids) ? draftPayload.release.distribution_store_ids : existingLocal.distribution_store_ids,
        current_step: draftPayload.current_step || existingLocal.current_step || 1,
        metadata: mergedMetadata
      });
    } else {
      savedRecord = onceStore.createRelease({
        id: crypto8.randomUUID(),
        userId: authUser.id,
        release_id: draftPayload.release_id,
        once_draft_id: onceDraftResult?.releaseId || draftPayload.once_draft_id,
        title: releaseTitle,
        primaryArtist,
        release_type: draftPayload.release?.type || "single",
        cover_art_url: draftPayload.release?.cover_art_file_url,
        audio_url: firstAudio,
        distribution_store_ids: Array.isArray(draftPayload.release?.distribution_store_ids) ? draftPayload.release.distribution_store_ids : [],
        status: "draft",
        current_step: draftPayload.current_step || 1,
        metadata: mergedMetadata
      });
      onceStore.logAudit({
        actor_user_id: authUser.id,
        actor_email: authUser.email,
        actor_role: authUser.isAdmin ? "admin" : "artist",
        action: "draft_created",
        release_id: savedRecord.id,
        once_release_id: savedRecord.once_draft_id || null,
        status: "info",
        summary: `Saved new release draft "${releaseTitle}"`,
        details: { currentStep: savedRecord.current_step, syncedToOnce: Boolean(onceDraftResult?.releaseId) }
      });
    }
    res.json({
      success: true,
      draft: savedRecord,
      onceDraftId: onceDraftResult?.releaseId || savedRecord?.once_draft_id || null,
      onceSyncStatus: onceDraftResult ? "synced" : token ? "sync_warning" : "local_only",
      onceSyncError: onceDraftError,
      onceWarnings: onceDraftResult?.submissionWarnings || []
    });
  } catch (err) {
    console.error("[ONCE Draft Save] Error:", err);
    res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});
onceEdgeRouter.post("/releases/quote", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const { token } = await resolveOnceTokenForUser(authUser.id);
    const { tracks, local_release_id } = req.body;
    if (!tracks || !Array.isArray(tracks) || tracks.length === 0) {
      return res.status(400).json({ error: "tracks array is required to price a release" });
    }
    if (!token) {
      return res.status(412).json({
        code: "once_token_missing",
        error: "Distribution service access token is not configured. Live quote and credit balance checks require a connected distribution token."
      });
    }
    const cleanTracks = tracks.map((t) => {
      const copy = { ...t };
      delete copy.audio_metadata;
      return copy;
    });
    const [quote, creditsInfo] = await Promise.all([
      onceClient.getReleaseQuote(cleanTracks, token),
      onceClient.getCredits(token).catch(() => null)
    ]);
    if (local_release_id) {
      const existing = onceStore.getRelease(local_release_id);
      if (existing && (existing.user_id === authUser.id || authUser.isAdmin)) {
        onceStore.updateRelease(existing.id, {
          last_quote: quote,
          credit_cost: quote?.cost?.totalCredits ?? existing.credit_cost
        });
      }
    }
    onceStore.logAudit({
      actor_user_id: authUser.id,
      actor_email: authUser.email,
      actor_role: authUser.isAdmin ? "admin" : "artist",
      action: "quote_generated",
      release_id: local_release_id || null,
      status: quote?.balance?.covered ? "success" : "warning",
      summary: `Generated distribution quote: ${quote?.cost?.totalCredits ?? "?"} credits ($${quote?.cost?.totalUsd ?? "?"})`,
      details: { quote, creditsInfo }
    });
    res.json({
      ...quote,
      accountCredits: creditsInfo?.credits ?? quote?.balance?.available ?? quote?.balance?.currentCredits ?? null
    });
  } catch (err) {
    console.error("[ONCE Quote] Error:", err);
    res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});
onceEdgeRouter.post("/releases", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const body = req.body;
  const {
    release,
    tracks,
    release_id,
    local_release_id,
    once_draft_id,
    rights_confirmed,
    confirmed,
    distribution_store_ids
  } = body;
  try {
    const { token } = await resolveOnceTokenForUser(authUser.id);
    if (!release || !Array.isArray(tracks) || tracks.length === 0) {
      return res.status(400).json({ error: "Release and at least one track are required" });
    }
    const normalizedStoreIds = distribution_store_ids !== void 0 ? distribution_store_ids : release.distribution_store_ids;
    const validationReport = await validateReleaseSubmission({
      release: { ...release, distribution_store_ids: normalizedStoreIds },
      tracks,
      distributionMode: "once_api",
      token
    });
    if (!validationReport.valid) {
      if (local_release_id) {
        const draft = onceStore.getRelease(local_release_id);
        if (draft && draft.user_id === authUser.id) {
          onceStore.updateRelease(draft.id, { validation_errors: validationReport.errors });
        }
      }
      onceStore.logAudit({
        actor_user_id: authUser.id,
        actor_email: authUser.email,
        actor_role: authUser.isAdmin ? "admin" : "artist",
        action: "validation_failed",
        release_id: local_release_id || release_id || null,
        status: "warning",
        summary: `Blocked incomplete release submission (${validationReport.errors.length} error(s))`,
        details: { errors: validationReport.errors, missingFields: validationReport.missingFields }
      });
      return res.status(422).json({
        type: "validation_error",
        code: "once_validation_failed",
        message: validationReport.errors[0]?.message || "Release metadata is incomplete or invalid.",
        details: validationReport.errors,
        warnings: validationReport.warnings,
        missingFields: validationReport.missingFields
      });
    }
    if (!rights_confirmed || !confirmed) {
      return res.status(400).json({
        type: "confirmation_required",
        code: "explicit_confirmation_required",
        message: "Please review your validation summary and confirm rights ownership before submitting."
      });
    }
    if (!token) {
      return res.status(412).json({
        type: "configuration_error",
        code: "once_token_missing",
        message: "Distribution service access token is not configured on the server. Save your release as a draft or use Zedbute Standard Distribution (K24)."
      });
    }
    const existingReleases = onceStore.listReleases(authUser.id);
    const duplicate = existingReleases.find(
      (r) => r.id !== local_release_id && r.title.toLowerCase() === release.title.toLowerCase() && r.primary_artist.toLowerCase() === release.primary_artist_name.toLowerCase() && r.submitted_at && r.status !== "failed" && r.status !== "rejected" && Date.now() - new Date(r.submitted_at).getTime() < 10 * 60 * 1e3
    );
    if (duplicate) {
      return res.status(409).json({
        type: "conflict_error",
        code: "duplicate_submission",
        message: `A release with this title was already submitted within the last 10 minutes (Distribution ID: ${duplicate.once_release_id || duplicate.id})`,
        onceReleaseId: duplicate.once_release_id
      });
    }
    let coverArtFileUrl = release.cover_art_file_url;
    if (/^https:\/\//i.test(coverArtFileUrl) && !coverArtFileUrl.includes("once.app")) {
      const importedCover = await onceClient.importFileFromUrl(
        {
          type: "coverArt",
          url: coverArtFileUrl,
          file_name: `${release.title.replace(/[^a-zA-Z0-9_-]/g, "_") || "cover"}.jpg`
        },
        token
      );
      coverArtFileUrl = importedCover.fileUrl;
    }
    const preparedTracks = [];
    for (let i = 0; i < tracks.length; i++) {
      const t = { ...tracks[i] };
      let audioFileUrl = t.audio_file_url;
      if (/^https:\/\//i.test(audioFileUrl) && !audioFileUrl.includes("once.app")) {
        const ext = audioFileUrl.split("?")[0].split(".").pop() || "wav";
        const importedAudio = await onceClient.importFileFromUrl(
          {
            type: "audio",
            url: audioFileUrl,
            file_name: `${t.title.replace(/[^a-zA-Z0-9_-]/g, "_") || `track_${i + 1}`}.${ext}`
          },
          token
        );
        audioFileUrl = importedAudio.fileUrl;
      }
      const cleanTrack = { ...t, audio_file_url: audioFileUrl };
      delete cleanTrack.audio_metadata;
      preparedTracks.push(cleanTrack);
    }
    const quote = await onceClient.getReleaseQuote(preparedTracks, token);
    const covered = quote?.balance?.covered ?? quote?.balance?.covered;
    if (covered === false) {
      const required = quote?.cost?.totalCredits ?? quote?.balance?.required ?? preparedTracks.length;
      const available = quote?.balance?.available ?? quote?.balance?.currentCredits ?? 0;
      const deficit = quote?.balance?.shortfallCredits ?? quote?.balance?.deficitCredits ?? Math.max(0, required - available);
      const adminMessage = `Insufficient distribution credits. Required: ${required}. Available: ${available}. Purchase credits to continue.`;
      if (local_release_id) {
        const draft = onceStore.getRelease(local_release_id);
        if (draft && draft.user_id === authUser.id) {
          onceStore.updateRelease(draft.id, {
            status: "pending",
            submission_error: adminMessage,
            last_quote: quote,
            credit_cost: required
          });
        }
      }
      onceStore.logAudit({
        actor_user_id: authUser.id,
        actor_email: authUser.email,
        actor_role: authUser.isAdmin ? "admin" : "artist",
        action: "submission_blocked_credits",
        release_id: local_release_id || release_id || null,
        status: "warning",
        summary: `Blocked submission due to insufficient distribution credits (${available}/${required})`,
        details: { quote }
      });
      return res.status(402).json({
        type: "insufficient_credits",
        code: "balance_insufficient",
        message: adminMessage,
        required,
        available,
        deficit,
        cost: quote.cost
      });
    }
    const cleanRelease = {
      ...release,
      cover_art_file_url: coverArtFileUrl,
      distribution_store_ids: normalizedStoreIds !== void 0 ? normalizedStoreIds : null
    };
    delete cleanRelease.cover_art_metadata;
    delete cleanRelease.description;
    if (!cleanRelease.upc) delete cleanRelease.upc;
    const submitPayload = {
      release: cleanRelease,
      tracks: preparedTracks,
      release_id: once_draft_id || release_id,
      rights_confirmed: true
    };
    const onceResult = await onceClient.submitRelease(submitPayload, token);
    const totalCost = quote?.cost?.totalCredits ?? preparedTracks.length;
    const targetStoreIds = Array.isArray(submitPayload.release.distribution_store_ids) ? submitPayload.release.distribution_store_ids : ONCE_FALLBACK_STORES.defaultStoreIds;
    const existingLocalRecord = local_release_id ? onceStore.getRelease(local_release_id) : null;
    const lockedExchangeRate = existingLocalRecord?.exchange_rate_snapshot ? existingLocalRecord.exchange_rate_snapshot : /* @__PURE__ */ (() => null)();
    const resolvedExchange = lockedExchangeRate ? { available: true, ...lockedExchangeRate } : await getZmwUsdExchangeRate();
    const snapshotToStore = resolvedExchange.available ? {
      baseCurrency: "ZMW",
      targetCurrency: "USD",
      zmwToUsdRate: resolvedExchange.zmwToUsdRate,
      usdToZmwRate: resolvedExchange.usdToZmwRate,
      rateDate: resolvedExchange.rateDate,
      fetchedAt: resolvedExchange.fetchedAt,
      source: resolvedExchange.source,
      isStale: resolvedExchange.isStale,
      staleReason: resolvedExchange.staleReason
    } : null;
    let savedRecord;
    if (local_release_id && existingLocalRecord) {
      savedRecord = onceStore.updateRelease(local_release_id, {
        release_id,
        once_release_id: onceResult.releaseId,
        once_draft_id: once_draft_id || void 0,
        title: release.title,
        primary_artist: release.primary_artist_name,
        release_type: release.type || "single",
        upc: onceResult.upc || void 0,
        isrc: preparedTracks[0]?.isrc,
        cover_art_url: coverArtFileUrl,
        audio_url: preparedTracks[0]?.audio_file_url,
        metadata: { release, tracks: preparedTracks, tracksCount: preparedTracks.length, distributionMode: "once_api" },
        distribution_store_ids: targetStoreIds,
        status: onceResult.status || "processing",
        credit_cost: totalCost,
        credits_debited: totalCost,
        last_quote: quote,
        exchange_rate_snapshot: snapshotToStore,
        validation_errors: [],
        submission_error: void 0,
        submitted_at: (/* @__PURE__ */ new Date()).toISOString()
      });
    } else {
      savedRecord = onceStore.createRelease({
        userId: authUser.id,
        release_id,
        once_release_id: onceResult.releaseId,
        once_draft_id,
        title: release.title,
        primaryArtist: release.primary_artist_name,
        release_type: release.type || "single",
        upc: onceResult.upc || void 0,
        isrc: preparedTracks[0]?.isrc,
        cover_art_url: coverArtFileUrl,
        audio_url: preparedTracks[0]?.audio_file_url,
        metadata: { release, tracks: preparedTracks, tracksCount: preparedTracks.length, distributionMode: "once_api" },
        distribution_store_ids: targetStoreIds,
        status: onceResult.status || "processing",
        credit_cost: totalCost,
        credits_debited: totalCost,
        last_quote: quote,
        exchange_rate_snapshot: snapshotToStore,
        validation_errors: [],
        submitted_at: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
    await recordFinancialTransactionSnapshot({
      transactionId: `once_rel_${savedRecord?.id || onceResult.releaseId}`,
      userId: authUser.id,
      releaseId: release_id || savedRecord?.id || null,
      onceReleaseId: onceResult.releaseId,
      title: release.title,
      paymentType: (release.type || "single").toLowerCase(),
      paymentGateway: "lenco",
      paymentStatus: "recorded",
      amountZmw: resolveReleaseZmwPrice({ release_type: release.type || "single" }),
      onceExpenseUsd: totalCost
    }).catch(() => {
    });
    const sql = getNeonSql();
    if (sql && release_id && isValidUuid(release_id)) {
      await sql`
        UPDATE public.music_releases
        SET status = 'processing', updated_at = ${(/* @__PURE__ */ new Date()).toISOString()}
        WHERE id = ${release_id}::uuid
      `;
    }
    onceStore.logAudit({
      actor_user_id: authUser.id,
      actor_email: authUser.email,
      actor_role: authUser.isAdmin ? "admin" : "artist",
      action: "release_submitted",
      release_id: savedRecord?.id || release_id || null,
      once_release_id: onceResult.releaseId,
      status: "success",
      summary: `Submitted "${release.title}" to ZedBute Distribution Engine (ID: ${onceResult.releaseId})`,
      details: {
        status: onceResult.status,
        upc: onceResult.upc,
        creditsDebited: totalCost,
        tracksCount: preparedTracks.length
      }
    });
    await notifyOnceSubmission({
      userId: authUser.id,
      releaseTitle: release.title,
      onceReleaseId: onceResult.releaseId
    }).catch(() => {
    });
    res.status(201).json({
      success: true,
      message: "Release submitted successfully to ZedBute Distribution Engine",
      releaseRecord: savedRecord,
      onceReleaseId: onceResult.releaseId,
      status: onceResult.status,
      upc: onceResult.upc
    });
  } catch (err) {
    console.error("[ONCE Submit] Error:", err);
    const errMsg = err?.message || "Failed to submit release to distribution";
    if (local_release_id && onceStore.getRelease(local_release_id)) {
      onceStore.updateRelease(local_release_id, {
        status: "failed",
        submission_error: errMsg
      });
    }
    onceStore.logAudit({
      actor_user_id: authUser.id,
      actor_email: authUser.email,
      actor_role: authUser.isAdmin ? "admin" : "artist",
      action: "submission_failed",
      release_id: local_release_id || release_id || null,
      status: "error",
      summary: `Distribution submission failed for "${release?.title || "Release"}"`,
      error_message: errMsg,
      details: { code: err?.code, type: err?.type, apiDetails: err?.details }
    });
    res.status(err.status || 500).json({
      error: errMsg,
      code: err.code,
      type: err.type,
      details: err.details
    });
  }
});
onceEdgeRouter.get("/releases", async (req, res) => {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const authUser = await requireAuthenticatedUser(req, res);
    if (!authUser) return;
    if (authUser.isAdmin && !req.query.userId) {
      const all = await getAllManagedReleases(authUser);
      return res.json(all);
    }
    const owned = await getUserOwnedReleases(authUser);
    return res.json(owned);
  }
  const userId = req.query.userId;
  const records = onceStore.listReleases(userId);
  res.json(records);
});
onceEdgeRouter.get("/releases/:id", async (req, res) => {
  const id = String(req.params.id);
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const authUser = await requireAuthenticatedUser(req, res);
    if (!authUser) return;
    if (authUser.isAdmin) {
      const all = await getAllManagedReleases(authUser);
      const found = all.find((r) => r.id === id || r.once_release_id === id || r.release_id === id);
      if (!found) return res.status(404).json({ error: "Release not found" });
      return res.json(found);
    }
    const verified = await getVerifiedOwnedRelease(id, authUser);
    if ("error" in verified) return res.status(verified.status).json({ error: verified.error });
    return res.json(verified.release);
  }
  const record = onceStore.getRelease(id) || onceStore.getReleaseByOnceId(id);
  if (!record) {
    return res.status(404).json({ error: "Release not found" });
  }
  res.json(record);
});
onceEdgeRouter.get("/releases/:id/status", async (req, res) => {
  try {
    const id = String(req.params.id);
    const token = await resolveOptionalTokenFromReq(req);
    const record = onceStore.getRelease(id) || onceStore.getReleaseByOnceId(id);
    const onceId = record?.once_release_id || id;
    const liveStatus = await onceClient.getReleaseStatus(onceId, token);
    if (record) {
      onceStore.updateRelease(record.id, {
        status: liveStatus.aggregateStatus || record.status,
        store_statuses: liveStatus.storeStatuses || record.store_statuses,
        artist_profiles: liveStatus.artistProfiles || record.artist_profiles
      });
      onceStore.logAudit({
        actor_role: "system",
        action: "status_synced",
        release_id: record.id,
        once_release_id: onceId,
        status: "info",
        summary: `Synced status for "${record.title}": ${liveStatus.aggregateStatus}`,
        details: { storeCount: liveStatus.storeStatuses?.length || 0 }
      });
    }
    res.json(liveStatus);
  } catch (err) {
    console.error("[ONCE Get Status] Error:", err);
    res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});
onceEdgeRouter.get("/releases/:id/job", async (req, res) => {
  try {
    const id = String(req.params.id);
    const token = await resolveOptionalTokenFromReq(req);
    const record = onceStore.getRelease(id) || onceStore.getReleaseByOnceId(id);
    const onceId = record?.once_release_id || id;
    const job = await onceClient.getReleaseJob(onceId, token);
    res.json(job);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});
onceEdgeRouter.post("/webhook", async (req, res) => {
  const result = await processOnceWebhook({
    rawBody: req.rawBody ?? Buffer.from(JSON.stringify(req.body || {})),
    parsedBody: req.body,
    headers: req.headers
  });
  return res.status(result.status).json(result.body);
});
onceEdgeRouter.post("/webhooks/register", async (req, res) => {
  const adminUser = await requireAdminUser(req, res);
  if (!adminUser) return;
  try {
    const { token } = await resolveOnceTokenForUser(adminUser.id);
    const { url, description, event_types } = req.body;
    if (!url || typeof url !== "string" || !url.startsWith("https://")) {
      return res.status(400).json({ error: "A valid https:// webhook url is required" });
    }
    const result = await onceClient.registerWebhook(
      {
        url,
        description: description || "Zedbute Distribution Engine Webhook Listener",
        event_types: event_types || ["release.status_changed", "release.approved"]
      },
      token
    );
    onceStore.logAudit({
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      actor_role: "admin",
      action: "webhook_registered",
      status: "success",
      summary: `Registered webhook URL: ${url}`,
      details: { webhookId: result.id }
    });
    res.status(201).json({
      id: result.id,
      url: result.url,
      registered: true,
      secretConfiguredInEnv: Boolean(getEnvVar("ONCE_WEBHOOK_SECRET")),
      message: "Webhook registered. Store the signing secret in your server configuration."
    });
  } catch (err) {
    console.error("[ONCE Register Webhook] Error:", err);
    res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});
onceEdgeRouter.get("/webhooks", async (req, res) => {
  const adminUser = await requireAdminUser(req, res);
  if (!adminUser) return;
  try {
    const { token } = await resolveOnceTokenForUser(adminUser.id);
    const endpoints = token ? await onceClient.listWebhooks(token).catch(() => []) : [];
    const localEvents = onceStore.listWebhookEvents(20);
    res.json({ endpoints, recentEvents: localEvents });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});
onceEdgeRouter.post("/financial/transactions", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const body = req.body;
    const transactionId = typeof body.transaction_id === "string" ? body.transaction_id.trim() : "";
    const paymentType = typeof body.payment_type === "string" ? body.payment_type.trim().toLowerCase() : "release";
    if (!transactionId) {
      return res.status(400).json({ error: "transaction_id is required" });
    }
    const settings = onceStore.getSettings();
    const standardSingleZmw = typeof settings.single_upload_price_zmw === "number" && settings.single_upload_price_zmw > 0 ? settings.single_upload_price_zmw : ZEDBUTE_SINGLE_PRICE_ZMW;
    const resolvedAmountZmw = paymentType === "release" ? standardSingleZmw : typeof body.amount_zmw === "number" && Number.isFinite(body.amount_zmw) && body.amount_zmw > 0 ? body.amount_zmw : 0;
    if (resolvedAmountZmw <= 0) {
      return res.status(400).json({ error: "amount_zmw must be a positive number" });
    }
    const status = body.payment_status === "pending" || body.payment_status === "recorded" ? body.payment_status : "verified";
    const tx = await recordFinancialTransactionSnapshot({
      transactionId,
      userId: authUser.id,
      releaseId: body.release_id || null,
      title: typeof body.title === "string" ? body.title.trim() : void 0,
      paymentType,
      paymentGateway: "lenco",
      paymentStatus: status,
      amountZmw: resolvedAmountZmw,
      processingFeeZmw: body.processing_fee_zmw,
      onceExpenseUsd: 0
    });
    onceStore.logAudit({
      actor_user_id: authUser.id,
      actor_email: authUser.email,
      actor_role: authUser.isAdmin ? "admin" : "artist",
      action: "financial_transaction_recorded",
      release_id: body.release_id || null,
      status: tx.exchange_rate_is_stale ? "warning" : "success",
      summary: `Recorded Lenco ZMW payment K${tx.amount_zmw}${tx.amount_usd !== null ? ` ($${tx.amount_usd} USD)` : " (USD rate unavailable)"}`,
      details: {
        transactionId: tx.transaction_id,
        paymentType: tx.payment_type,
        amountZmw: tx.amount_zmw,
        amountUsd: tx.amount_usd,
        zmwToUsdRate: tx.zmw_to_usd_rate,
        exchangeRateSource: tx.exchange_rate_source,
        isStale: tx.exchange_rate_is_stale
      }
    });
    await notifyPaymentConfirmation({
      userId: authUser.id,
      transactionId: tx.transaction_id,
      paymentType: tx.payment_type,
      amountZmw: tx.amount_zmw,
      amountUsd: tx.amount_usd !== null ? tx.amount_usd : void 0,
      releaseTitle: typeof body.title === "string" ? body.title.trim() : void 0
    }).catch(() => {
    });
    res.status(201).json({ success: true, transaction: tx });
  } catch (err) {
    console.error("[ONCE Financial Transaction] Error:", err);
    res.status(500).json({ error: err?.message || "Failed to record financial transaction" });
  }
});
onceEdgeRouter.get("/admin/metrics", async (req, res) => {
  const adminUser = await requireAdminUser(req, res);
  if (!adminUser) return;
  try {
    const metrics = onceStore.getMetrics();
    let onceCredits = null;
    let creditBalance = null;
    if (getEnvVar("ONCE_ACCESS_TOKEN") || getEnvVar("ONCE_CLIENT_ID")) {
      try {
        onceCredits = await onceClient.getCredits();
        if (typeof onceCredits?.credits === "number") {
          creditBalance = onceCredits.credits;
        } else if (typeof onceCredits?.balance === "number") {
          creditBalance = onceCredits.balance;
        }
      } catch (e) {
        onceCredits = { error: e.message };
      }
    }
    const forceRefreshRate = req.query.refreshRate === "1" || req.query.refreshRate === "true";
    const allReleases = await getAllManagedReleases(adminUser);
    const recordedTransactions = onceStore.listFinancialTransactions(500);
    const financialSummary = await calculateZedbuteFinancialSummary(
      allReleases,
      creditBalance,
      recordedTransactions,
      forceRefreshRate
    );
    if (financialSummary.lowCreditWarning) {
      onceStore.logAudit({
        actor_role: "system",
        action: "low_credit_alert",
        status: "warning",
        summary: `Distribution credit balance is running low (${financialSummary.remainingOnceCredits} credits remaining)`,
        details: { remainingCredits: financialSummary.remainingOnceCredits }
      });
    }
    const settings = onceStore.getSettings();
    const webhooks = onceStore.listWebhookEvents(10);
    res.json({
      metrics,
      onceCredits,
      financialSummary,
      settings,
      recentWebhooks: webhooks,
      webhookSecretConfigured: Boolean(getEnvVar("ONCE_WEBHOOK_SECRET"))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
onceEdgeRouter.get("/admin/releases", async (req, res) => {
  const adminUser = await requireAdminUser(req, res);
  if (!adminUser) return;
  try {
    const releases = await getAllManagedReleases(adminUser);
    res.json(releases);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
onceEdgeRouter.get("/admin/audit-logs", async (req, res) => {
  const adminUser = await requireAdminUser(req, res);
  if (!adminUser) return;
  try {
    const action = typeof req.query.action === "string" ? req.query.action : void 0;
    const status = typeof req.query.status === "string" ? req.query.status : void 0;
    const releaseId = typeof req.query.releaseId === "string" ? req.query.releaseId : void 0;
    const limit = req.query.limit ? Math.min(500, Math.max(1, Number(req.query.limit))) : 150;
    const localLogs = onceStore.listAuditLogs({ action, status, releaseId, limit });
    let dbLogs = [];
    const sql = getNeonSql();
    if (sql) {
      try {
        const conditions = [];
        const params = [];
        if (action && action !== "all") {
          params.push(action);
          conditions.push(`action = $${params.length}`);
        }
        if (status && status !== "all") {
          params.push(status);
          conditions.push(`status = $${params.length}`);
        }
        if (releaseId && isValidUuid(releaseId)) {
          params.push(releaseId);
          conditions.push(`release_id = $${params.length}::uuid`);
        }
        params.push(limit);
        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
        const rows = await sql.query(
          `SELECT * FROM public.once_audit_logs ${whereClause} ORDER BY created_at DESC LIMIT $${params.length}`,
          params
        );
        if (Array.isArray(rows)) {
          dbLogs = rows;
        }
      } catch {
      }
    }
    const merged = /* @__PURE__ */ new Map();
    for (const log of [...dbLogs, ...localLogs]) {
      if (!merged.has(log.id)) merged.set(log.id, log);
    }
    const sorted = Array.from(merged.values()).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, limit);
    res.json(sorted);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
onceEdgeRouter.post("/admin/review/:id", async (req, res) => {
  const adminUser = await requireAdminUser(req, res);
  if (!adminUser) return;
  try {
    const id = String(req.params.id);
    const { action, notes } = req.body;
    let record = onceStore.getRelease(id);
    if (!record) {
      const managed = await getAllManagedReleases(adminUser);
      const found = managed.find((r) => r.id === id || r.once_release_id === id || r.release_id === id);
      if (found) {
        record = onceStore.createRelease({
          ...found,
          userId: found.user_id,
          primaryArtist: found.primary_artist
        });
      }
    }
    if (!record) {
      return res.status(404).json({ error: "Release not found in distribution engine" });
    }
    if (action === "reject") {
      const reason = notes?.trim() || "Rejected by Zedbute administrator during metadata/quality review.";
      const updated = onceStore.updateRelease(record.id, {
        status: "rejected",
        submission_error: reason,
        review_notes: reason,
        reviewed_by: adminUser.email || adminUser.id,
        reviewed_at: (/* @__PURE__ */ new Date()).toISOString()
      });
      onceStore.logAudit({
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        actor_role: "admin",
        action: "admin_rejected",
        release_id: record.id,
        once_release_id: record.once_release_id || null,
        status: "warning",
        summary: `Rejected "${record.title}"`,
        error_message: reason,
        details: { notes: reason }
      });
      if (record.user_id) {
        await notifyReleaseStatusChange({
          userId: record.user_id,
          releaseId: record.release_id || record.id,
          releaseTitle: record.title,
          status: "rejected",
          reason
        }).catch(() => {
        });
      }
      return res.json({ success: true, message: "Release marked as rejected", release: updated });
    }
    if (action === "approve_manual") {
      const updated = onceStore.updateRelease(record.id, {
        status: "approved",
        submission_error: void 0,
        review_notes: notes || "Approved by administrator",
        reviewed_by: adminUser.email || adminUser.id,
        reviewed_at: (/* @__PURE__ */ new Date()).toISOString(),
        approved_at: (/* @__PURE__ */ new Date()).toISOString()
      });
      onceStore.logAudit({
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        actor_role: "admin",
        action: "admin_approved",
        release_id: record.id,
        once_release_id: record.once_release_id || null,
        status: "success",
        summary: `Approved "${record.title}"`,
        details: { notes }
      });
      if (record.user_id) {
        await notifyReleaseStatusChange({
          userId: record.user_id,
          releaseId: record.release_id || record.id,
          releaseTitle: record.title,
          status: "approved"
        }).catch(() => {
        });
      }
      return res.json({ success: true, message: "Release approved", release: updated });
    }
    if (action === "sync_status") {
      const onceId = record.once_release_id;
      if (!onceId) {
        return res.status(400).json({ error: "Release has not been submitted for distribution yet (no distribution ID)." });
      }
      const { token } = await resolveOnceTokenForUser(record.user_id);
      const liveStatus = await onceClient.getReleaseStatus(onceId, token);
      const updated = onceStore.updateRelease(record.id, {
        status: liveStatus.aggregateStatus || record.status,
        store_statuses: liveStatus.storeStatuses || record.store_statuses,
        artist_profiles: liveStatus.artistProfiles || record.artist_profiles
      });
      onceStore.logAudit({
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        actor_role: "admin",
        action: "status_synced",
        release_id: record.id,
        once_release_id: onceId,
        status: "info",
        summary: `Admin synced "${record.title}" status: ${liveStatus.aggregateStatus}`,
        details: { aggregateStatus: liveStatus.aggregateStatus }
      });
      return res.json({ success: true, message: `Synced status: ${liveStatus.aggregateStatus}`, release: updated });
    }
    if (action === "approve_and_submit") {
      const { token } = await resolveOnceTokenForUser(record.user_id);
      if (!token) {
        return res.status(412).json({
          code: "once_token_missing",
          error: "Distribution service access token is not configured on the server."
        });
      }
      const meta = record.metadata || {};
      const releaseInput = meta.release;
      const tracksInput = meta.tracks || [
        {
          title: record.title,
          audio_file_url: record.audio_url || "",
          explicit_flag: false,
          writers: [{ name: record.primary_artist }]
        }
      ];
      if (!releaseInput) {
        return res.status(422).json({ error: "Release metadata is missing from draft." });
      }
      const validation = await validateReleaseSubmission({
        release: releaseInput,
        tracks: tracksInput,
        distributionMode: "once_api",
        token
      });
      if (!validation.valid) {
        onceStore.updateRelease(record.id, { validation_errors: validation.errors });
        return res.status(422).json({
          code: "once_validation_failed",
          error: validation.errors[0]?.message || "Release failed validation checks.",
          details: validation.errors
        });
      }
      const cleanRelease = { ...releaseInput };
      delete cleanRelease.cover_art_metadata;
      delete cleanRelease.description;
      if (!cleanRelease.upc) delete cleanRelease.upc;
      const cleanTracks = tracksInput.map((t) => {
        const copy = { ...t };
        delete copy.audio_metadata;
        return copy;
      });
      const onceResult = await onceClient.submitRelease(
        {
          release: cleanRelease,
          tracks: cleanTracks,
          release_id: record.once_draft_id || record.release_id,
          rights_confirmed: true
        },
        token
      );
      const snapshotToKeep = record.exchange_rate_snapshot ? record.exchange_rate_snapshot : await (async () => {
        const ex = await getZmwUsdExchangeRate();
        return ex.available ? {
          baseCurrency: "ZMW",
          targetCurrency: "USD",
          zmwToUsdRate: ex.zmwToUsdRate,
          usdToZmwRate: ex.usdToZmwRate,
          rateDate: ex.rateDate,
          fetchedAt: ex.fetchedAt,
          source: ex.source,
          isStale: ex.isStale,
          staleReason: ex.staleReason
        } : null;
      })();
      const onceExpenseCredits = record.credit_cost || cleanTracks.length || 1;
      const updated = onceStore.updateRelease(record.id, {
        once_release_id: onceResult.releaseId,
        status: onceResult.status || "processing",
        upc: onceResult.upc || record.upc,
        credits_debited: onceExpenseCredits,
        exchange_rate_snapshot: snapshotToKeep,
        submission_error: void 0,
        validation_errors: [],
        review_notes: notes || "Reviewed and dispatched for distribution by admin",
        reviewed_by: adminUser.email || adminUser.id,
        reviewed_at: (/* @__PURE__ */ new Date()).toISOString(),
        submitted_at: (/* @__PURE__ */ new Date()).toISOString()
      });
      await recordFinancialTransactionSnapshot({
        transactionId: `once_rel_${record.id}`,
        userId: record.user_id,
        releaseId: record.release_id || record.id,
        onceReleaseId: onceResult.releaseId,
        title: record.title,
        paymentType: (record.release_type || "single").toLowerCase(),
        paymentGateway: "lenco",
        paymentStatus: "recorded",
        amountZmw: resolveReleaseZmwPrice(record),
        onceExpenseUsd: onceExpenseCredits
      }).catch(() => {
      });
      onceStore.logAudit({
        actor_user_id: adminUser.id,
        actor_email: adminUser.email,
        actor_role: "admin",
        action: "admin_approved_and_submitted",
        release_id: record.id,
        once_release_id: onceResult.releaseId,
        status: "success",
        summary: `Admin approved and submitted "${record.title}" (${onceResult.releaseId})`,
        details: { notes, status: onceResult.status }
      });
      if (record.user_id) {
        await notifyReleaseStatusChange({
          userId: record.user_id,
          releaseId: record.release_id || record.id,
          releaseTitle: record.title,
          status: "approved"
        }).catch(() => {
        });
        await notifyOnceSubmission({
          userId: record.user_id,
          releaseTitle: record.title,
          onceReleaseId: onceResult.releaseId
        }).catch(() => {
        });
      }
      return res.json({ success: true, message: "Release approved and submitted for distribution", release: updated });
    }
    res.status(400).json({ error: "Unsupported review action" });
  } catch (err) {
    const errMsg = err?.message || "Admin review action failed";
    onceStore.updateRelease(String(req.params.id), {
      submission_error: errMsg,
      status: "failed"
    });
    onceStore.logAudit({
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      actor_role: "admin",
      action: "submission_failed",
      release_id: String(req.params.id),
      status: "error",
      summary: "Admin distribution submission failed",
      error_message: errMsg,
      details: { code: err?.code }
    });
    res.status(err.status || 500).json({ error: errMsg, code: err.code, details: err.details });
  }
});
onceEdgeRouter.get("/admin/settings", (_req, res) => {
  res.json(onceStore.getSettings());
});
onceEdgeRouter.post("/admin/settings", async (req, res) => {
  const adminUser = await requireAdminUser(req, res);
  if (!adminUser) return;
  try {
    const updated = onceStore.updateSettings(req.body);
    onceStore.logAudit({
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      actor_role: "admin",
      action: "settings_updated",
      status: "info",
      summary: `Updated engine settings (Single fee: K${updated.single_upload_price_zmw})`,
      details: { ...updated }
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
onceEdgeRouter.post("/admin/retry/:id", async (req, res) => {
  const adminUser = await requireAdminUser(req, res);
  if (!adminUser) return;
  try {
    const id = String(req.params.id);
    let record = onceStore.getRelease(id);
    if (!record) {
      const managed = await getAllManagedReleases(adminUser);
      const found = managed.find((r) => r.id === id || r.once_release_id === id || r.release_id === id);
      if (found) {
        record = onceStore.createRelease({
          ...found,
          userId: found.user_id,
          primaryArtist: found.primary_artist
        });
      }
    }
    if (!record) {
      return res.status(404).json({ error: "Release not found" });
    }
    const { token } = await resolveOnceTokenForUser(record.user_id);
    if (!token) {
      return res.status(412).json({ code: "once_token_missing", error: "Distribution service access token is not configured." });
    }
    if (!["failed", "rejected", "pending"].includes(record.status)) {
      return res.status(400).json({ error: "Only pending, failed, or rejected releases can be retried" });
    }
    const metadata = record.metadata;
    if (!metadata?.release) {
      return res.status(422).json({ error: "Metadata is missing for retry" });
    }
    const cleanRelease = { ...metadata.release };
    delete cleanRelease.cover_art_metadata;
    delete cleanRelease.description;
    if (!cleanRelease.upc) delete cleanRelease.upc;
    const retryTracks = (metadata.tracks || metadata.release.tracks || [
      {
        title: record.title,
        audio_file_url: record.audio_url || "",
        explicit_flag: false,
        writers: [{ name: record.primary_artist }]
      }
    ]).map((t) => {
      const copy = { ...t };
      delete copy.audio_metadata;
      return copy;
    });
    const retryPayload = {
      release: cleanRelease,
      tracks: retryTracks,
      release_id: record.release_id,
      rights_confirmed: true
    };
    const onceResult = await onceClient.submitRelease(retryPayload, token);
    const retryExpenseCredits = record.credits_debited || record.credit_cost || retryTracks.length || 1;
    const updated = onceStore.updateRelease(record.id, {
      once_release_id: onceResult.releaseId,
      status: onceResult.status || "processing",
      credits_debited: retryExpenseCredits,
      submission_error: void 0,
      submitted_at: (/* @__PURE__ */ new Date()).toISOString()
    });
    await recordFinancialTransactionSnapshot({
      transactionId: `once_rel_${record.id}`,
      userId: record.user_id,
      releaseId: record.release_id || record.id,
      onceReleaseId: onceResult.releaseId,
      title: record.title,
      paymentType: (record.release_type || "single").toLowerCase(),
      paymentGateway: "lenco",
      paymentStatus: "recorded",
      amountZmw: resolveReleaseZmwPrice(record),
      onceExpenseUsd: retryExpenseCredits
    }).catch(() => {
    });
    onceStore.logAudit({
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      actor_role: "admin",
      action: "admin_retried",
      release_id: record.id,
      once_release_id: onceResult.releaseId,
      status: "success",
      summary: `Admin retried submission "${record.title}" (${onceResult.releaseId})`,
      details: { status: onceResult.status }
    });
    res.json({
      success: true,
      message: "Release retry submitted successfully",
      release: updated
    });
  } catch (err) {
    const errMsg = err?.message || "Failed to retry submission";
    onceStore.updateRelease(String(req.params.id), { submission_error: errMsg });
    onceStore.logAudit({
      actor_user_id: adminUser.id,
      actor_email: adminUser.email,
      actor_role: "admin",
      action: "submission_failed",
      release_id: String(req.params.id),
      status: "error",
      summary: "Admin retry failed",
      error_message: errMsg,
      details: { code: err?.code }
    });
    res.status(err.status || 500).json({ error: errMsg, code: err.code });
  }
});
onceEdgeRouter.get("/analytics/summary", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const dateRange = validateAnalyticsDateRange({
      range: typeof req.query.range === "string" ? req.query.range : void 0,
      fromDate: typeof req.query.fromDate === "string" ? req.query.fromDate : void 0,
      toDate: typeof req.query.toDate === "string" ? req.query.toDate : void 0
    });
    const payload = await buildArtistAnalyticsOverview(authUser, dateRange);
    res.json(payload);
  } catch (err) {
    if (err instanceof OnceMcpError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    const message = err instanceof Error ? err.message : "Failed to load artist performance analytics";
    console.error("[ONCE Analytics Summary] Error:", message);
    res.status(500).json({ error: message });
  }
});
onceEdgeRouter.get("/analytics/releases/:releaseId", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const releaseId = String(req.params.releaseId || "");
    const dateRange = validateAnalyticsDateRange({
      range: typeof req.query.range === "string" ? req.query.range : void 0,
      fromDate: typeof req.query.fromDate === "string" ? req.query.fromDate : void 0,
      toDate: typeof req.query.toDate === "string" ? req.query.toDate : void 0
    });
    let distributorId = void 0;
    if (typeof req.query.distributorId === "string" && req.query.distributorId.trim() !== "") {
      const parsed = Number(req.query.distributorId);
      if (!Number.isInteger(parsed)) {
        return res.status(400).json({ error: "distributorId must be an integer store ID" });
      }
      distributorId = parsed;
    }
    const payload = await buildReleaseAnalytics(authUser, releaseId, dateRange, distributorId);
    res.json(payload);
  } catch (err) {
    if (err instanceof OnceMcpError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    const message = err instanceof Error ? err.message : "Failed to load release performance analytics";
    console.error("[ONCE Release Analytics] Error:", message);
    res.status(500).json({ error: message });
  }
});
onceEdgeRouter.get("/analytics/admin/summary", async (req, res) => {
  const adminUser = await requireAdminUser(req, res);
  if (!adminUser) return;
  try {
    const dateRange = validateAnalyticsDateRange({
      range: typeof req.query.range === "string" ? req.query.range : void 0,
      fromDate: typeof req.query.fromDate === "string" ? req.query.fromDate : void 0,
      toDate: typeof req.query.toDate === "string" ? req.query.toDate : void 0
    });
    const payload = await buildAdminAnalyticsOverview(adminUser, dateRange);
    res.json(payload);
  } catch (err) {
    if (err instanceof OnceMcpError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    const message = err instanceof Error ? err.message : "Failed to load admin analytics overview";
    console.error("[ONCE Admin Analytics] Error:", message);
    res.status(500).json({ error: message });
  }
});
onceEdgeRouter.get("/notifications", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const list = await getUserNotifications(authUser.id);
    res.json({ notifications: list });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Failed to load notifications" });
  }
});
onceEdgeRouter.post("/notifications/:id/read", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const ok = await markNotificationRead(String(req.params.id), authUser.id);
    res.json({ success: ok });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Failed to update notification" });
  }
});
onceEdgeRouter.post("/notifications/read-all", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const ok = await markAllNotificationsRead(authUser.id);
    res.json({ success: ok });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Failed to update notifications" });
  }
});
onceEdgeRouter.post("/notifications", async (req, res) => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const { title, message, type, metadata } = req.body || {};
    if (!title || !message) {
      return res.status(400).json({ error: "Missing required title or message" });
    }
    const created = await sendNotification({
      userId: authUser.id,
      title: String(title),
      message: String(message),
      type: type || "general",
      metadata: metadata || {}
    });
    res.status(201).json({ success: true, notification: created });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Failed to create notification" });
  }
});

// server/edgeApiHandler.ts
init_runtimeEnv();

// server/storageRoutes.ts
init_neon();
import { Router as Router2 } from "express";
import multer from "multer";
var uploadMultipartFile = multer({
  limits: { fileSize: 250 * 1024 * 1024 },
  storage: multer.memoryStorage()
});
async function handleStoragePresign(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  const rawBody = params.body && typeof params.body === "object" && !Array.isArray(params.body) ? params.body : null;
  if (!rawBody) {
    return { status: 400, body: { error: "Invalid request payload" } };
  }
  const folder = typeof rawBody.folder === "string" ? rawBody.folder.trim() : "";
  const fileName = typeof rawBody.fileName === "string" ? rawBody.fileName.trim() : "";
  const contentType = typeof rawBody.contentType === "string" ? rawBody.contentType.trim() : "";
  const fileSizeBytes = Number(rawBody.fileSizeBytes);
  if (!folder || !fileName || !contentType) {
    return {
      status: 400,
      body: { error: "folder, fileName, contentType, and fileSizeBytes are required" }
    };
  }
  const presigned = await createR2PresignedUpload(
    {
      userId: auth.user.id,
      folder,
      fileName,
      contentType,
      fileSizeBytes
    },
    env
  );
  if ("error" in presigned) {
    return { status: presigned.status, body: { error: presigned.error } };
  }
  return {
    status: 200,
    body: presigned.data
  };
}
async function handleStorageDirectUpload(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { status: auth.status, body: { error: auth.error } };
  }
  const validated = validateR2UploadInput({
    folder: params.folder,
    contentType: params.contentType,
    fileSizeBytes: params.body.byteLength
  });
  if (!validated.ok) {
    return { status: validated.status, body: { error: validated.error } };
  }
  const cfgResult = getR2Config(env);
  if ("error" in cfgResult) {
    return { status: 503, body: { error: cfgResult.error } };
  }
  try {
    const uploaded = await uploadBufferToR2(
      {
        userId: auth.user.id,
        folder: validated.folder,
        fileName: params.fileName || `${validated.folder}-${Date.now()}`,
        contentType: validated.normalizedMime,
        body: params.body
      },
      env
    );
    if (!uploaded) {
      return { status: 503, body: { error: "Cloudflare R2 storage is not configured" } };
    }
    return { status: 200, body: uploaded };
  } catch (err) {
    return {
      status: 502,
      body: { error: err?.message || "Cloudflare R2 server upload failed" }
    };
  }
}
async function handleStorageFileRead(objectKey, env) {
  return readR2CoverArtObject(objectKey.trim(), env);
}
async function handleAdminMediaDownload(params, env) {
  const auth = await authenticateBearerToken(params.authorizationHeader, env);
  if ("error" in auth) {
    return { ok: false, status: auth.status, error: auth.error };
  }
  if (!auth.user.isAdmin) {
    return { ok: false, status: 403, error: "Administrator access required" };
  }
  return readR2AdminMediaObject(params.objectKey.trim(), env);
}
var storageRouter = Router2();
storageRouter.post("/presign", async (req, res) => {
  try {
    const result = await handleStoragePresign({
      authorizationHeader: req.headers.authorization,
      body: req.body
    });
    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error("[R2 Presign] Error:", err?.message || err);
    return res.status(500).json({ error: "Failed to prepare file upload" });
  }
});
storageRouter.post(
  "/upload",
  uploadMultipartFile.single("file"),
  async (req, res) => {
    try {
      const file = req.file;
      if (!file || !file.buffer) {
        return res.status(400).json({ error: "No file uploaded" });
      }
      const folder = typeof req.body?.folder === "string" ? req.body.folder.trim() : "";
      const contentType = typeof req.body?.contentType === "string" && req.body.contentType.trim() || file.mimetype || "application/octet-stream";
      const result = await handleStorageDirectUpload({
        authorizationHeader: req.headers.authorization,
        folder,
        fileName: file.originalname || "upload.bin",
        contentType,
        body: file.buffer
      });
      return res.status(result.status).json(result.body);
    } catch (err) {
      console.error("[R2 Server Upload] Error:", err?.message || err);
      return res.status(500).json({ error: err?.message || "Failed to upload file to Cloudflare R2" });
    }
  }
);
storageRouter.get("/file", async (req, res) => {
  try {
    const key = typeof req.query.key === "string" ? req.query.key : "";
    const result = await handleStorageFileRead(key);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    return res.status(200).send(Buffer.from(result.body));
  } catch (err) {
    console.error("[R2 File Read] Error:", err?.message || err);
    return res.status(500).json({ error: "Failed to load cover art" });
  }
});
storageRouter.get("/admin-download", async (req, res) => {
  try {
    const key = typeof req.query.key === "string" ? req.query.key : "";
    const result = await handleAdminMediaDownload({
      authorizationHeader: req.headers.authorization,
      objectKey: key
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`);
    return res.status(200).send(Buffer.from(result.body));
  } catch (err) {
    console.error("[R2 Admin Download] Error:", err?.message || err);
    return res.status(500).json({ error: "Failed to download media file" });
  }
});

// server/edgeApiHandler.ts
function buildCorsHeaders(request, env) {
  const origin = request.headers.get("origin") || "";
  const allowedOrigins = getAllowedOrigins(origin, env);
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin"
  };
  if (origin && allowedOrigins.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Credentials"] = "true";
  }
  return headers;
}
function jsonResponse(status, body, corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders
    }
  });
}
async function parseJsonBody(request) {
  try {
    const text = await request.text();
    if (!text.trim()) return { ok: true, data: {} };
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}
async function handleEdgeApiRequest(request, env = {}, options) {
  setActiveRuntimeEnv(env);
  const corsHeaders = buildCorsHeaders(request, env);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const authHeader = request.headers.get("authorization");
  try {
    if (request.method === "GET" && pathname === "/api/health") {
      return jsonResponse(
        200,
        {
          status: "ok",
          service: "Zedbute Music Distribution Engine",
          runtime: options?.runtimeName || "serverless-api",
          time: (/* @__PURE__ */ new Date()).toISOString()
        },
        corsHeaders
      );
    }
    if (request.method === "POST" && (pathname === "/api/storage/presign" || pathname === "/api/r2/presign")) {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await handleStoragePresign({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "POST" && (pathname === "/api/storage/upload" || pathname === "/api/r2/upload")) {
      let formData;
      try {
        formData = await request.formData();
      } catch {
        return jsonResponse(400, { error: "Invalid multipart form data" }, corsHeaders);
      }
      const fileEntry = formData.get("file");
      if (!fileEntry || typeof fileEntry === "string" || typeof fileEntry.arrayBuffer !== "function") {
        return jsonResponse(400, { error: "No file uploaded" }, corsHeaders);
      }
      const fileBlob = fileEntry;
      const folderEntry = formData.get("folder");
      const contentTypeEntry = formData.get("contentType");
      const folder = typeof folderEntry === "string" ? folderEntry.trim() : "";
      const contentType = typeof contentTypeEntry === "string" && contentTypeEntry.trim() || fileBlob.type || "application/octet-stream";
      const fileName = typeof fileBlob.name === "string" && fileBlob.name ? fileBlob.name : "upload.bin";
      const body = Buffer3.from(await fileBlob.arrayBuffer());
      const res = await handleStorageDirectUpload(
        {
          authorizationHeader: authHeader,
          folder,
          fileName,
          contentType,
          body
        },
        env
      );
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "GET" && (pathname === "/api/storage/file" || pathname === "/api/r2/file")) {
      const key = url.searchParams.get("key") || "";
      const res = await handleStorageFileRead(key, env);
      if (!res.ok) return jsonResponse(res.status, { error: res.error }, corsHeaders);
      return new Response(res.body, {
        status: 200,
        headers: {
          "Content-Type": res.contentType,
          "Cache-Control": "public, max-age=31536000, immutable",
          ...corsHeaders
        }
      });
    }
    if (request.method === "GET" && (pathname === "/api/storage/admin-download" || pathname === "/api/r2/admin-download")) {
      const key = url.searchParams.get("key") || "";
      const res = await handleAdminMediaDownload(
        { authorizationHeader: authHeader, objectKey: key },
        env
      );
      if (!res.ok) return jsonResponse(res.status, { error: res.error }, corsHeaders);
      return new Response(res.body, {
        status: 200,
        headers: {
          "Content-Type": res.contentType,
          "Content-Disposition": `attachment; filename="${res.fileName}"`,
          ...corsHeaders
        }
      });
    }
    if (request.method === "POST" && pathname === "/api/auth/admin-login") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const clientIp = options?.clientIpHeader && request.headers.get(options.clientIpHeader) || request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
      const origin = request.headers.get("origin") || request.headers.get("referer") || void 0;
      const res = await handleAdminLogin(
        { clientIp, origin, body: parsed.data },
        {
          getEnv: () => ({
            adminEmail: env.ADMIN_EMAIL,
            adminPassword: env.ADMIN_PASSWORD
          }),
          isConfigured: () => Boolean(env.DATABASE_URL && (env.NEON_URL || env.VITE_NEON_URL)),
          ensureAdminAccount: async (email, password, reqOrigin) => {
            const { provisionNeonAdminAccount: provisionNeonAdminAccount2 } = await Promise.resolve().then(() => (init_adminAuth(), adminAuth_exports));
            return provisionNeonAdminAccount2(email, password, env, reqOrigin || origin);
          }
        }
      );
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "GET" && pathname === "/api/auth/admin-status") {
      const res = await handleAdminStatus(authHeader, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "GET" && pathname === "/api/releases/mine") {
      const res = await listUserReleasesHandler({ authorizationHeader: authHeader }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "POST" && pathname === "/api/releases/submit") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await submitReleaseHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "POST" && pathname === "/api/releases/mark-pending") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await markReleasePendingHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "POST" && pathname === "/api/payments/verify-lenco") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await verifyLencoPaymentHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "POST" && pathname === "/api/emails/claim-instructions") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await sendClaimInstructionsHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "POST" && pathname === "/api/emails/playlist-submission") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await notifyPlaylistSubmissionHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "POST" && pathname === "/api/emails/playlist-status") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await notifyPlaylistStatusHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "POST" && pathname === "/api/admin/payouts/complete") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await completePayoutHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "POST" && pathname === "/api/admin/wallets/credit") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await creditWalletHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "GET" && pathname === "/api/admin/releases") {
      const res = await listAdminReleasesHandler({ authorizationHeader: authHeader }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "POST" && pathname === "/api/admin/releases/review") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await reviewAdminReleaseHandler(
        { authorizationHeader: authHeader, body: parsed.data },
        env
      );
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "POST" && pathname === "/api/admin/premium/approve") {
      const parsed = await parseJsonBody(request);
      if (!parsed.ok) return jsonResponse(400, { error: "Invalid JSON payload" }, corsHeaders);
      const res = await approvePremiumHandler({ authorizationHeader: authHeader, body: parsed.data }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (request.method === "POST" && (pathname === "/api/webhooks/once" || pathname === "/api/webhooks/distribution")) {
      const rawBuf = Buffer3.from(await request.arrayBuffer());
      let parsedBody = {};
      try {
        parsedBody = JSON.parse(rawBuf.toString("utf8"));
      } catch {
        parsedBody = {};
      }
      const headers = {};
      request.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });
      const res = await processOnceWebhook({ rawBody: rawBuf, parsedBody, headers }, env);
      return jsonResponse(res.status, res.body, corsHeaders);
    }
    if (pathname.startsWith("/api/once")) {
      const subPath = pathname.slice("/api/once".length) || "/";
      const onceRes = await onceEdgeRouter.handleFetch(request, subPath);
      if (onceRes) {
        const clonedHeaders = new Headers(onceRes.headers);
        for (const [k, v] of Object.entries(corsHeaders)) {
          clonedHeaders.set(k, v);
        }
        return new Response(onceRes.body, {
          status: onceRes.status,
          headers: clonedHeaders
        });
      }
    }
    return jsonResponse(404, { error: "API route not found" }, corsHeaders);
  } catch (err) {
    console.error(`[${options?.runtimeName || "API"}] Unhandled API error:`, err?.message || err);
    return jsonResponse(500, { error: "Internal server error" }, corsHeaders);
  }
}

// server/vercelHandler.ts
var config = {
  api: {
    bodyParser: false
  }
};
var SKIP_REQUEST_HEADERS = /* @__PURE__ */ new Set([
  "content-length",
  "transfer-encoding",
  "expect"
]);
var SKIP_RESPONSE_HEADERS = /* @__PURE__ */ new Set([
  "content-encoding",
  "transfer-encoding",
  "content-length"
]);
function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => {
      chunks.push(typeof chunk === "string" ? Buffer4.from(chunk) : chunk);
    });
    req.on("end", () => resolve(Buffer4.concat(chunks)));
    req.on("error", reject);
  });
}
function buildRequestUrl(req) {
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
async function handler(req, res) {
  try {
    const method = (req.method || "GET").toUpperCase();
    const fullUrl = buildRequestUrl(req);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === void 0) continue;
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
      }
    }
    let body;
    if (method !== "GET" && method !== "HEAD") {
      const raw = await readRawBody(req);
      if (raw.length > 0) {
        body = new Uint8Array(raw);
      }
    }
    const webRequest = new Request(fullUrl, {
      method,
      headers,
      ...body ? { body } : {}
    });
    const webResponse = await handleEdgeApiRequest(webRequest, process.env, {
      runtimeName: "vercel-serverless-function",
      clientIpHeader: "x-real-ip"
    });
    res.statusCode = webResponse.status;
    webResponse.headers.forEach((value, key) => {
      const lowerKey = key.toLowerCase();
      if (SKIP_RESPONSE_HEADERS.has(lowerKey) || lowerKey === "set-cookie") return;
      res.setHeader(key, value);
    });
    const getSetCookie = webResponse.headers.getSetCookie;
    if (typeof getSetCookie === "function") {
      const cookies = getSetCookie.call(webResponse.headers);
      if (cookies.length > 0) {
        res.setHeader("set-cookie", cookies);
      }
    }
    const responseBuffer = Buffer4.from(await webResponse.arrayBuffer());
    if (responseBuffer.length > 0 && method !== "HEAD") {
      res.setHeader("content-length", responseBuffer.length);
    }
    res.end(method === "HEAD" ? void 0 : responseBuffer);
  } catch (err) {
    console.error("[Vercel API] Unhandled request error:", err?.message || err);
    if (!res.headersSent) {
      const payload = Buffer4.from(
        JSON.stringify({
          error: "Internal server error",
          message: err?.message ? String(err.message) : "Unexpected API failure"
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
export {
  config,
  handler as default
};
