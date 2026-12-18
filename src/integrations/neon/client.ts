import { createClient } from "@neon/neon-js/supabase";
import type { Database } from "./types";

const RAW_NEON_URL = (import.meta.env.VITE_NEON_URL as string | undefined)?.trim() || "";
const FALLBACK_NEON_URL = "https://unconfigured.c-2.us-east-2.aws.neon.build/neondb";

export const IS_NEON_CONFIGURED = Boolean(RAW_NEON_URL);

/**
 * Derive both Neon Auth and Neon Data API endpoints from VITE_NEON_URL, whether the user
 * supplies the base Neon URL, a `.neonauth.` Auth URL, or a `.apirest.` Data API URL.
 */
export function deriveNeonEndpoints(inputUrl: string): { auth: string; dataApi: string } {
  const safeInput = (inputUrl || FALLBACK_NEON_URL).trim();
  const parsed = new URL(safeInput);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Invalid VITE_NEON_URL protocol: "${parsed.protocol}"`);
  }
  const hostLabels = parsed.hostname.split(".");
  if (hostLabels.length < 3) {
    throw new Error(`Invalid VITE_NEON_URL hostname: "${parsed.hostname}"`);
  }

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
}

let clientBaseUrl = FALLBACK_NEON_URL;
try {
  if (RAW_NEON_URL) {
    deriveNeonEndpoints(RAW_NEON_URL);
    clientBaseUrl = RAW_NEON_URL;
  }
} catch {
  clientBaseUrl = FALLBACK_NEON_URL;
}

const rawNeonClient = (() => {
  try {
    return createClient<Database>(clientBaseUrl, {
      deriveUrls: deriveNeonEndpoints,
    });
  } catch (err) {
    console.error("[Neon Client] Failed initializing with configured URL, using fallback:", err);
    return createClient<Database>(FALLBACK_NEON_URL, {
      deriveUrls: deriveNeonEndpoints,
    });
  }
})();

export type NeonClientInstance = typeof rawNeonClient;
export type NeonSessionResponse = Awaited<ReturnType<typeof rawNeonClient.auth.getSession>>;
export type AuthSession = NonNullable<NeonSessionResponse["data"]["session"]>;
export type AuthUser = AuthSession["user"];

type AuthListener = (event: string, session: AuthSession | null) => void;

const AUTH_TOKEN_STORAGE_KEY = "zedbute_auth_token";

function readStoredAuthToken(): string | null {
  try {
    if (typeof window === "undefined") return null;
    return window.sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

function writeStoredAuthToken(token: string | null): void {
  try {
    if (typeof window === "undefined") return;
    if (token) {
      window.sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function createServerBackedLocalClient(): NeonClientInstance {
  let memorySession: AuthSession | null = null;
  let initialSessionPromise: Promise<AuthSession | null> | null = null;
  let hydratedFromServer = false;
  const listeners = new Set<AuthListener>();

  const emitAuthEvent = (event: string, nextSession: AuthSession | null) => {
    for (const cb of listeners) {
      try {
        cb(event, nextSession);
      } catch {
        // Ignore subscriber errors
      }
    }
  };

  const setMemorySession = (nextSession: AuthSession | null, event?: string) => {
    memorySession = nextSession;
    hydratedFromServer = true;
    writeStoredAuthToken(nextSession?.access_token ?? null);
    if (event) {
      emitAuthEvent(event, nextSession);
    }
  };

  const fetchServerSession = async (): Promise<AuthSession | null> => {
    if (hydratedFromServer) return memorySession;
    if (initialSessionPromise) return initialSessionPromise;

    initialSessionPromise = (async () => {
      try {
        const storedToken = readStoredAuthToken();
        const res = await fetch("/api/auth/session", {
          method: "GET",
          credentials: "same-origin",
          headers: storedToken ? { Authorization: `Bearer ${storedToken}` } : {},
        });
        if (!res.ok) {
          hydratedFromServer = true;
          return null;
        }
        const payload = (await res.json().catch(() => null)) as {
          session?: AuthSession | null;
        } | null;
        memorySession = payload?.session ?? null;
        writeStoredAuthToken(memorySession?.access_token ?? null);
        hydratedFromServer = true;
        return memorySession;
      } catch {
        hydratedFromServer = true;
        return null;
      } finally {
        initialSessionPromise = null;
      }
    })();

    return initialSessionPromise;
  };

  const createEmptyQueryChain = (table: string) => {
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      neq: () => chain,
      in: () => chain,
      is: () => chain,
      gt: () => chain,
      gte: () => chain,
      lt: () => chain,
      lte: () => chain,
      order: () => chain,
      limit: () => chain,
      insert: () => ({
        select: () => ({
          single: async () => ({
            data: null,
            error: { message: "Database (VITE_NEON_URL) is not configured." },
          }),
        }),
        then: (resolve: (val: any) => any) =>
          resolve({
            data: null,
            error: { message: "Database (VITE_NEON_URL) is not configured." },
          }),
      }),
      update: () => chain,
      upsert: () => chain,
      delete: () => chain,
      maybeSingle: async () => {
        if (table === "user_roles" && (memorySession?.user as any)?.app_metadata?.role === "admin") {
          return { data: { role: "admin" }, error: null };
        }
        if (table === "profiles" && memorySession?.user) {
          const u = memorySession.user;
          return {
            data: {
              id: u.id,
              email: u.email,
              full_name: (u.user_metadata as any)?.full_name ?? null,
              artist_name: (u.user_metadata as any)?.full_name ?? null,
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
      single: async () => ({ data: null, error: null }),
      then: (resolve: (val: any) => any) => {
        if (table === "user_roles" && (memorySession?.user as any)?.app_metadata?.role === "admin") {
          return resolve({ data: [{ role: "admin" }], error: null });
        }
        return resolve({ data: [], error: null });
      },
    };
    return chain;
  };

  const localAuth = {
    async getSession() {
      const session = await fetchServerSession();
      return { data: { session }, error: null };
    },
    async getUser() {
      const session = await fetchServerSession();
      return { data: { user: session?.user ?? null }, error: null };
    },
    onAuthStateChange(callback: AuthListener) {
      listeners.add(callback);
      return {
        data: {
          subscription: {
            unsubscribe: () => {
              listeners.delete(callback);
            },
          },
        },
      };
    },
    async signInWithPassword(credentials: { email: string; password: string }) {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(credentials),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        session?: AuthSession | null;
        user?: AuthUser | null;
        error?: string;
      };
      if (!res.ok || !payload.session) {
        return {
          data: { user: null, session: null },
          error: { message: payload?.error || "Invalid email or password." },
        };
      }
      setMemorySession(payload.session, "SIGNED_IN");
      return {
        data: { user: payload.user ?? payload.session.user, session: payload.session },
        error: null,
      };
    },
    async signUp(credentials: {
      email: string;
      password: string;
      options?: { emailRedirectTo?: string; data?: Record<string, unknown> };
    }) {
      const fullName =
        (typeof credentials.options?.data?.full_name === "string" && credentials.options.data.full_name) ||
        (typeof credentials.options?.data?.displayName === "string" && credentials.options.data.displayName) ||
        "";
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          email: credentials.email,
          password: credentials.password,
          fullName,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        session?: AuthSession | null;
        user?: AuthUser | null;
        error?: string;
      };
      if (!res.ok || !payload.session) {
        return {
          data: { user: null, session: null },
          error: { message: payload?.error || "Could not create account." },
        };
      }
      setMemorySession(payload.session, "SIGNED_IN");
      return {
        data: { user: payload.user ?? payload.session.user, session: payload.session },
        error: null,
      };
    },
    async signOut() {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      }).catch(() => {});
      setMemorySession(null, "SIGNED_OUT");
      return { error: null };
    },
    async updateUser(attributes: { data?: Record<string, unknown>; password?: string }) {
      const token = memorySession?.access_token || readStoredAuthToken();
      const res = await fetch("/api/auth/update-user", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: "same-origin",
        body: JSON.stringify(attributes),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        session?: AuthSession | null;
        user?: AuthUser | null;
        error?: string;
      };
      if (!res.ok) {
        return {
          data: { user: null },
          error: { message: payload?.error || "Failed to update account." },
        };
      }
      if (payload.session) {
        setMemorySession(payload.session, "USER_UPDATED");
      }
      return {
        data: { user: payload.user ?? memorySession?.user ?? null },
        error: null,
      };
    },
    async resetPasswordForEmail(email: string) {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        return {
          data: null,
          error: { message: payload?.error || "Password reset is unavailable." },
        };
      }
      return { data: {}, error: null };
    },
    async signInWithOAuth() {
      return {
        data: { url: null, provider: "google" },
        error: {
          message:
            "Google sign-in requires Neon Auth (VITE_NEON_URL) to be configured. Please sign in with email and password.",
        },
      };
    },
  };

  return {
    auth: localAuth,
    from: (table: string) => createEmptyQueryChain(table),
  } as unknown as NeonClientInstance;
}

export const neon: NeonClientInstance = IS_NEON_CONFIGURED
  ? rawNeonClient
  : createServerBackedLocalClient();
