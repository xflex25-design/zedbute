// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";

const mockUserId = "11111111-1111-4111-8111-111111111111";

vi.mock("../../server/neon", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../server/neon")>();
  return {
    ...actual,
    authenticateBearerToken: vi.fn(async (authHeader?: string | null) => {
      if (authHeader === "Bearer valid-test-token") {
        return {
          ok: true,
          user: {
            id: mockUserId,
            email: "artist@zedbute.com",
            jwt: "valid-test-token",
            isAdmin: false,
          },
        };
      }
      return { ok: false, status: 401, error: "Authentication required" };
    }),
  };
});

import { verifyLencoPaymentHandler } from "../../server/appRoutes";

describe("verifyLencoPaymentHandler", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 503 when LENCO_SECRET_KEY is missing (never fakes success)", async () => {
    const result = await verifyLencoPaymentHandler(
      {
        authorizationHeader: "Bearer valid-test-token",
        body: { reference: "zedbute-release-abc123", amount: 50, currency: "ZMW" },
      },
      {}
    );

    expect(result.status).toBe(503);
    expect(result.body).toEqual(
      expect.objectContaining({ error: expect.stringMatching(/LENCO_SECRET_KEY/i) })
    );
  });

  it("verifies zedbute-release references against LENCO_BASE_URL and returns string tx status", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          message: "Collection fetched successfully",
          data: {
            status: "successful",
            amount: "50.00",
            currency: "ZMW",
            reference: "zedbute-release-abc123",
            lencoReference: "LNC-999",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await verifyLencoPaymentHandler(
      {
        authorizationHeader: "Bearer valid-test-token",
        body: { reference: "zedbute-release-abc123", amount: 50, currency: "ZMW" },
      },
      {
        LENCO_SECRET_KEY: "test_secret_key",
        LENCO_BASE_URL: "https://sandbox.lenco.co/",
      }
    );

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://sandbox.lenco.co/access/v2/collections/status/zedbute-release-abc123",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          Authorization: "Bearer test_secret_key",
        }),
      })
    );
    expect(result.status).toBe(200);
    expect(result.body).toEqual(
      expect.objectContaining({
        status: "successful",
        data: expect.objectContaining({ lencoReference: "LNC-999" }),
      })
    );
  });

  it("rejects underpaid transactions (e.g. K24 paid when K50 required)", async () => {
    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          data: {
            status: "successful",
            amount: 24,
            currency: "ZMW",
            reference: "zedbute-release-underpaid",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await verifyLencoPaymentHandler(
      {
        authorizationHeader: "Bearer valid-test-token",
        body: { reference: "zedbute-release-underpaid", amount: 50, currency: "ZMW" },
      },
      { LENCO_SECRET_KEY: "test_secret_key" }
    );

    expect(result.status).toBe(400);
    expect(result.body).toEqual(
      expect.objectContaining({ error: expect.stringMatching(/less than/i) })
    );
  });

  it("rejects mismatched currency", async () => {
    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          data: {
            status: "successful",
            amount: 50,
            currency: "USD",
            reference: "zedbute-release-usd",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await verifyLencoPaymentHandler(
      {
        authorizationHeader: "Bearer valid-test-token",
        body: { reference: "zedbute-release-usd", amount: 50, currency: "ZMW" },
      },
      { LENCO_SECRET_KEY: "test_secret_key" }
    );

    expect(result.status).toBe(400);
    expect(result.body).toEqual(
      expect.objectContaining({ error: expect.stringMatching(/currency/i) })
    );
  });

  it("returns actual failed status instead of faking success", async () => {
    vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: true,
          data: {
            status: "failed",
            amount: 50,
            currency: "ZMW",
            reference: "zedbute-release-declined",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await verifyLencoPaymentHandler(
      {
        authorizationHeader: "Bearer valid-test-token",
        body: { reference: "zedbute-release-declined", amount: 50, currency: "ZMW" },
      },
      { LENCO_SECRET_KEY: "test_secret_key" }
    );

    expect(result.status).toBe(200);
    expect(result.body).toEqual(expect.objectContaining({ status: "failed" }));
  });

  it("returns 502 on upstream network error instead of faking success", async () => {
    vi.spyOn(global, "fetch").mockRejectedValueOnce(new Error("Network timeout"));

    const result = await verifyLencoPaymentHandler(
      {
        authorizationHeader: "Bearer valid-test-token",
        body: { reference: "zedbute-release-neterr", amount: 50, currency: "ZMW" },
      },
      { LENCO_SECRET_KEY: "test_secret_key" }
    );

    expect(result.status).toBe(502);
  });
});
