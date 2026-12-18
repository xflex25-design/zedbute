// @vitest-environment node
import crypto from "node:crypto";
import { describe, it, expect, vi, beforeEach } from "vitest";

function hashBetterAuthScryptForTest(password: string): string {
  const saltHex = crypto.randomBytes(16).toString("hex");
  const key = crypto.scryptSync(password.normalize("NFKC"), saltHex, 64, {
    N: 16384,
    r: 16,
    p: 1,
    maxmem: 128 * 16384 * 16 * 2,
  });
  return `${saltHex}:${key.toString("hex")}`;
}

describe("Database-Backed Admin Auth", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("verifies both Better Auth (r=16) and localAuth (r=8) scrypt hashes", async () => {
    const { verifyPasswordHash } = await import("../../server/localAuth");
    const pw = "AdminPass#2026!";

    const betterAuthHash = hashBetterAuthScryptForTest(pw);
    expect(verifyPasswordHash(pw, betterAuthHash)).toBe(true);
    expect(verifyPasswordHash("WrongPassword!", betterAuthHash)).toBe(false);

    const saltHex = crypto.randomBytes(16).toString("hex");
    const r8Key = crypto.scryptSync(pw.normalize("NFKC"), saltHex, 64, {
      N: 16384,
      r: 8,
      p: 1,
    });
    const r8Hash = `${saltHex}:${r8Key.toString("hex")}`;
    expect(verifyPasswordHash(pw, r8Hash)).toBe(true);
    expect(verifyPasswordHash("WrongPassword!", r8Hash)).toBe(false);
  });

  it("authenticates a Neon DB admin (neon_auth + public.user_roles) when NEON_URL is unset", async () => {
    const adminUuid = "11111111-2222-4333-8444-555555555555";
    const adminEmail = "dbadmin@zedbute.com";
    const adminPass = "SuperSecretAdmin!99";
    const betterHash = hashBetterAuthScryptForTest(adminPass);

    const mockSql = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const queryText = strings.join("?");
      if (queryText.includes('FROM neon_auth."user"') && !queryText.includes("public.user_roles")) {
        const lookupEmail = String(values[0] || "").toLowerCase();
        if (lookupEmail === adminEmail) {
          return [
            {
              id: adminUuid,
              email: adminEmail,
              name: "ZedBute Admin",
              created_at: "2026-01-01T00:00:00.000Z",
            },
          ];
        }
        return [];
      }
      if (queryText.includes('FROM neon_auth."account"')) {
        if (String(values[0]) === adminUuid) {
          return [{ password: betterHash, provider_id: "credential" }];
        }
        return [];
      }
      if (queryText.includes("FROM public.profiles")) {
        return [];
      }
      if (queryText.includes("FROM public.user_roles")) {
        if (String(values[0]) === adminUuid || String(values[0]).toLowerCase() === adminEmail) {
          return [{ "?column?": 1 }];
        }
        return [];
      }
      return [];
    });

    vi.doMock("../../server/neon", async (importOriginal) => {
      const actual = await importOriginal<typeof import("../../server/neon")>();
      return {
        ...actual,
        getNeonSql: () => mockSql as any,
        isUserAdminInDb: async (userId: string, _env?: unknown, email?: string) =>
          userId === adminUuid || email?.toLowerCase() === adminEmail,
        resolveNeonUrl: () => "",
        deriveNeonEndpoints: () => null,
      };
    });

    const { handleLocalLogin, handleLocalSession } = await import("../../server/localAuth");
    const { authenticateBearerToken } = await import("../../server/neon");

    const loginRes = await handleLocalLogin(
      {
        clientIp: "127.0.0.1",
        body: { email: "DBADMIN@ZEDBUTE.COM", password: adminPass },
      },
      { AUTH_JWT_SECRET: "test-jwt-secret" }
    );

    expect(loginRes.status).toBe(200);
    expect(loginRes.token).toBeTruthy();
    expect((loginRes.body.user as any)?.id).toBe(adminUuid);
    expect((loginRes.body.user as any)?.app_metadata?.role).toBe("admin");

    const sessionRes = await handleLocalSession(loginRes.token!, {
      AUTH_JWT_SECRET: "test-jwt-secret",
    });
    expect(sessionRes.status).toBe(200);
    expect((sessionRes.body.user as any)?.app_metadata?.role).toBe("admin");

    const bearerRes = await authenticateBearerToken(`Bearer ${loginRes.token}`, {
      AUTH_JWT_SECRET: "test-jwt-secret",
    });
    expect(bearerRes.ok).toBe(true);
    if (bearerRes.ok) {
      expect(bearerRes.user.id).toBe(adminUuid);
      expect(bearerRes.user.isAdmin).toBe(true);
    }

    const badPassRes = await handleLocalLogin(
      {
        clientIp: "127.0.0.1",
        body: { email: adminEmail, password: "incorrect-password" },
      },
      { AUTH_JWT_SECRET: "test-jwt-secret" }
    );
    expect(badPassRes.status).toBe(401);
  });
});
