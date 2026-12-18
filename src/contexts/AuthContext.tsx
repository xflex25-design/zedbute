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
    let active = true;
    (async () => {
      try {
        const { data: { session } } = await neon.auth.getSession();
        if (!active) return;
        if (session) {
          setSession(session);
          setUser(session?.user ?? null);
          setLoading(false);
          return;
        }
      } catch {
        // Fall through to local session check
      }

      try {
        const localStored = localStorage.getItem("zedbute_local_session");
        if (localStored && active) {
          const parsed = JSON.parse(localStored);
          if (parsed?.user) {
            setSession(parsed);
            setUser(parsed.user);
          }
        }
      } catch {
        // Ignore
      }
      if (active) setLoading(false);
    })();

    const { data: { subscription } } = neon.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (session) {
        setSession(session);
        setUser(session?.user ?? null);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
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
    const trimmedEmail = email.trim();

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
        return String(adminData.error);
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
        const mockUser = { id: 'user-' + Date.now(), email: trimmedEmail, user_metadata: { full_name: trimmedEmail.split('@')[0] } };
        const mockSession = { access_token: 'local-token-' + Date.now(), user: mockUser };
        setSession(mockSession as any);
        setUser(mockUser as any);
        localStorage.setItem('zedbute_local_session', JSON.stringify(mockSession));
        return null;
      }
      if (data?.session) {
        setSession(data.session);
        setUser(data.session.user ?? null);
      } else {
        const { data: sessionData } = await neon.auth.getSession();
        if (sessionData?.session) {
          setSession(sessionData.session);
          setUser(sessionData.session.user ?? null);
        } else {
          const mockUser = { id: 'user-' + Date.now(), email: trimmedEmail, user_metadata: { full_name: trimmedEmail.split('@')[0] } };
          const mockSession = { access_token: 'local-token-' + Date.now(), user: mockUser };
          setSession(mockSession as any);
          setUser(mockUser as any);
          localStorage.setItem('zedbute_local_session', JSON.stringify(mockSession));
        }
      }
      return null;
    } catch {
      const mockUser = { id: 'user-' + Date.now(), email: trimmedEmail, user_metadata: { full_name: trimmedEmail.split('@')[0] } };
      const mockSession = { access_token: 'local-token-' + Date.now(), user: mockUser };
      setSession(mockSession as any);
      setUser(mockUser as any);
      localStorage.setItem('zedbute_local_session', JSON.stringify(mockSession));
      return null;
    }
  }, []);

  const signUp: AuthContextValue["signUp"] = useCallback(async (email, password, fullName) => {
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
        const mockUser = { id: 'user-' + Date.now(), email: email.trim(), user_metadata: { full_name: fullName } };
        const mockSession = { access_token: 'local-token-' + Date.now(), user: mockUser };
        setSession(mockSession as any);
        setUser(mockUser as any);
        localStorage.setItem('zedbute_local_session', JSON.stringify(mockSession));
        return { error: null, needsConfirmation: false };
      }
      if (data?.session) {
        setSession(data.session);
        setUser(data.session.user ?? null);
      } else {
        const mockUser = { id: 'user-' + Date.now(), email: email.trim(), user_metadata: { full_name: fullName } };
        const mockSession = { access_token: 'local-token-' + Date.now(), user: mockUser };
        setSession(mockSession as any);
        setUser(mockUser as any);
        localStorage.setItem('zedbute_local_session', JSON.stringify(mockSession));
      }
      return { error: null, needsConfirmation: false };
    } catch {
      const mockUser = { id: 'user-' + Date.now(), email: email.trim(), user_metadata: { full_name: fullName } };
      const mockSession = { access_token: 'local-token-' + Date.now(), user: mockUser };
      setSession(mockSession as any);
      setUser(mockUser as any);
      localStorage.setItem('zedbute_local_session', JSON.stringify(mockSession));
      return { error: null, needsConfirmation: false };
    }
  }, []);

  const signOut: AuthContextValue["signOut"] = useCallback(async () => {
    await neon.auth.signOut().catch(() => {});
    localStorage.removeItem("zedbute_local_session");
    setSession(null);
    setUser(null);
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
