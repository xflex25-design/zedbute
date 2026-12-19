export type RuntimeEnv = Record<string, string | undefined>;

let activeRuntimeEnv: RuntimeEnv = {};

export function setActiveRuntimeEnv(env?: RuntimeEnv): void {
  activeRuntimeEnv = env ? { ...env } : {};
}

export function getRuntimeEnv(override?: RuntimeEnv): RuntimeEnv {
  const procEnv: RuntimeEnv =
    typeof process !== "undefined" && process.env ? (process.env as RuntimeEnv) : {};
  return {
    ...procEnv,
    ...activeRuntimeEnv,
    ...(override || {}),
  };
}

export function getEnvVar(key: string, override?: RuntimeEnv): string {
  const env = getRuntimeEnv(override);
  const raw = env[key];
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/^["']+|["']+$/g, "").trim();
}

export function isNodeRuntime(): boolean {
  return typeof process !== "undefined" && Boolean(process.versions?.node);
}

export function getAllowedOrigins(requestOrigin?: string, override?: RuntimeEnv): string[] {
  const configured = getEnvVar("APP_URL", override) || getEnvVar("ALLOWED_ORIGIN", override);
  const defaults = [
    "https://www.zedbute.com",
    "https://zedbute.com",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ];
  const origins = new Set<string>(defaults);
  if (configured) {
    for (const part of configured.split(",")) {
      const cleaned = part.trim().replace(/\/+$/, "");
      if (cleaned) origins.add(cleaned);
    }
  }
  if (
    requestOrigin &&
    /^https:\/\/[a-z0-9.-]+\.(?:pages\.dev|vercel\.app|run\.app|aistudio\.google\.com)$/i.test(requestOrigin)
  ) {
    origins.add(requestOrigin);
  }
  return Array.from(origins);
}
