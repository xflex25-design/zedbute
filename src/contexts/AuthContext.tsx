import { createContext, useContext, useEffect, useState, useCallback, useRef, type ReactNode } from "react";
import { neon, IS_NEON_CONFIGURED, type AuthUser, type AuthSession } from "@/integrations/neon/client";

const MISSING_ENV = (() => {
  const missing: string[] = [];
  if (!IS_NEON_CONFIGURED) missing.push("VITE_NEON_URL");
  return missing;
})();

interface AuthContextValue {
  user: AuthUser | null;
  session: AuthSession | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: string | null; needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<string | null>;
  updatePassword: (password: string, options?: { token?: string; currentPassword?: string }) => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function formatAuthError(error: { message?: string; name?: string } | unknown): string {
  const rawMessage =
    error && typeof error === "object" && "message" in error && typeof error.message === "string"
      ? error.message
      : error instanceof Error
      ? error.message
      : "Authentication request failed. Please try again.";
  const rawName =
    error && typeof error === "object" && "name" in error && typeof error.name === "string"
      ? error.name
      : "";
  const lower = rawMessage.toLowerCase();

  if (lower.includes("email not confirmed") || lower.includes("email not verified")) {
    return "Please confirm your email address before logging in. Check your inbox for the confirmation link.";
  }
  if (lower.includes("invalid login credentials") || lower.includes("invalid email or password")) {
    return "Invalid email or password. If you signed up with Google, click \"Continue with Google\" or use \"Forgot password?\" to set a password.";
  }
  if (
    lower.includes("invalid origin") ||
    lower.includes("trusted domain") ||
    lower.includes("invalid callbackurl") ||
    lower.includes("failed to get oauth url")
  ) {
    const origin = typeof window !== "undefined" ? window.location.origin : "this domain";
    return `Authentication is blocked for ${origin}. Add it under Neon Console → Auth → Domains (Trusted Domains).`;
  }
  if (rawName === "AuthRetryableFetchError" || lower.includes("failed to fetch") || lower.includes("networkerror")) {
    return "Unable to reach the authentication service. Please check your connection or reload the page and try again.";
  }
  return rawMessage;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);
  const envIssues = useRef(MISSING_ENV);
  const backfilledName = useRef(false);

  useEffect(() => {
    if (envIssues.current.length > 0) {
      console.warn(
        `Missing Neon env vars: ${envIssues.current.join(", ")}. ` +
        "Create a .env file in the project root. See .env.example for reference."
      );
      setLoading(false);
      return;
    }

    neon.auth
      .getSession()
      .then(({ data: { session } }) => {
        setSession(session);
        setUser(session?.user ?? null);
      })
      .catch(() => {
        setSession(null);
        setUser(null);
      })
      .finally(() => {
        setLoading(false);
      });

    const { data: { subscription } } = neon.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  // After an OAuth redirect, strip the #access_token fragment from the URL
  // using replaceState so no navigation/redirect is triggered.
  useEffect(() => {
    if (!session) return;
    if (window.location.hash.includes("access_token")) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, [session]);

  useEffect(() => {
    if (!user || backfilledName.current) return;
    const meta = user.user_metadata ?? {};
    if (meta.full_name) return;
    const name = meta.name
      ?? meta.displayName
      ?? user.identities?.find((i) => i.provider === "google")?.identity_data?.name
      ?? user.identities?.find((i) => i.provider === "google")?.identity_data?.full_name
      ?? null;
    if (!name) return;
    backfilledName.current = true;
    neon.auth.updateUser({ data: { name, full_name: name } }).catch(() => {});
  }, [user]);

  const signIn: AuthContextValue["signIn"] = useCallback(async (email, password) => {
    if (envIssues.current.length > 0) return `Missing env vars: ${envIssues.current.join(", ")}`;

    const trimmedEmail = email.trim();
    let adminProvisionError: string | null = null;

    try {
      const adminRes = await fetch("/api/auth/admin-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmedEmail, password }),
      });
      if (adminRes.status === 429) {
        const errData = await adminRes.json().catch(() => null);
        return errData?.error || "Too many login attempts. Please try again later.";
      }
      const adminData = await adminRes.json().catch(() => null);
      if (adminData?.adminMatched && !adminData?.provisioned && adminData?.error) {
        adminProvisionError = String(adminData.error);
      }
    } catch {
      // Proceed to standard Neon Auth sign-in if endpoint is unreachable
    }

    try {
      const { data, error } = await neon.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (error) {
        return adminProvisionError || formatAuthError(error);
      }
      if (data?.session) {
        setSession(data.session);
        setUser(data.session.user ?? null);
      } else {
        const { data: sessionData } = await neon.auth.getSession();
        if (sessionData?.session) {
          setSession(sessionData.session);
          setUser(sessionData.session.user ?? null);
        }
      }
      return null;
    } catch (err) {
      return adminProvisionError || formatAuthError(err);
    }
  }, []);

  const signUp: AuthContextValue["signUp"] = useCallback(async (email, password, fullName) => {
    if (envIssues.current.length > 0) return { error: `Missing env vars: ${envIssues.current.join(", ")}`, needsConfirmation: false };
    try {
      const { data, error } = await neon.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth`,
          data: { displayName: fullName, full_name: fullName },
        },
      });
      if (error) {
        const lowerMsg = (error.message || "").toLowerCase();
        if (lowerMsg.includes("failed to retrieve user session")) {
          return { error: null, needsConfirmation: true };
        }
        return { error: formatAuthError(error), needsConfirmation: false };
      }
      return { error: null, needsConfirmation: !data.session };
    } catch (err) {
      return { error: formatAuthError(err), needsConfirmation: false };
    }
  }, []);

  const signOut: AuthContextValue["signOut"] = useCallback(async () => {
    await neon.auth.signOut().catch(() => {});
  }, []);

  const resetPassword: AuthContextValue["resetPassword"] = useCallback(async (email) => {
    if (envIssues.current.length > 0) return `Missing env vars: ${envIssues.current.join(", ")}`;
    try {
      const { error } = await neon.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      return error ? formatAuthError(error) : null;
    } catch (err) {
      return formatAuthError(err);
    }
  }, []);

  const updatePassword: AuthContextValue["updatePassword"] = useCallback(async (password, options) => {
    if (envIssues.current.length > 0) return `Missing env vars: ${envIssues.current.join(", ")}`;
    try {
      const betterAuth = (neon.auth as unknown as {
        getBetterAuthInstance?: () => {
          resetPassword?: (args: { newPassword: string; token?: string }) => Promise<{ error?: { message?: string } | null }>;
          changePassword?: (args: { newPassword: string; currentPassword: string; revokeOtherSessions?: boolean }) => Promise<{ error?: { message?: string } | null }>;
        };
      }).getBetterAuthInstance?.();

      if (options?.token && betterAuth?.resetPassword) {
        const result = await betterAuth.resetPassword({
          newPassword: password,
          token: options.token,
        });
        return result?.error ? formatAuthError(result.error) : null;
      }

      if (options?.currentPassword && betterAuth?.changePassword) {
        const result = await betterAuth.changePassword({
          newPassword: password,
          currentPassword: options.currentPassword,
        });
        return result?.error ? formatAuthError(result.error) : null;
      }

      const { error } = await neon.auth.updateUser({ password });
      return error ? formatAuthError(error) : null;
    } catch (err) {
      return formatAuthError(err);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, session, loading, signIn, signUp, signOut, resetPassword, updatePassword }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
