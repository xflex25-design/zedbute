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

export const neon = (() => {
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

export type NeonClientInstance = typeof neon;
export type NeonSessionResponse = Awaited<ReturnType<typeof neon.auth.getSession>>;
export type AuthSession = NonNullable<NeonSessionResponse["data"]["session"]>;
export type AuthUser = AuthSession["user"];
