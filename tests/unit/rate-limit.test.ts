import { describe, expect, it } from "vitest";
import { checkRateLimit, getClientIp, resetRateLimits } from "@/lib/rate-limit";

describe("fixed-window rate limiter", () => {
  it("allows requests up to the limit then blocks", () => {
    const start = 1_000_000;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const result = checkRateLimit("login:1.2.3.4", 3, 60_000, start + attempt);
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(3 - attempt);
    }
    const blocked = checkRateLimit("login:1.2.3.4", 3, 60_000, start + 10);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("starts a fresh window once the old one expires", () => {
    const start = 2_000_000;
    checkRateLimit("checkout:ip", 1, 10_000, start);
    expect(checkRateLimit("checkout:ip", 1, 10_000, start + 5_000).allowed).toBe(false);
    expect(checkRateLimit("checkout:ip", 1, 10_000, start + 10_001).allowed).toBe(true);
  });

  it("keeps independent buckets per key", () => {
    const start = 3_000_000;
    checkRateLimit("login:ip-a:user@example.com", 1, 60_000, start);
    expect(checkRateLimit("login:ip-a:user@example.com", 1, 60_000, start + 1).allowed).toBe(false);
    expect(checkRateLimit("login:ip-a:other@example.com", 1, 60_000, start + 1).allowed).toBe(true);
    expect(checkRateLimit("login:ip-b:user@example.com", 1, 60_000, start + 1).allowed).toBe(true);
  });

  it("resets when asked (test helper)", () => {
    const start = 4_000_000;
    checkRateLimit("scope:key", 1, 60_000, start);
    expect(checkRateLimit("scope:key", 1, 60_000, start + 1).allowed).toBe(false);
    resetRateLimits();
    expect(checkRateLimit("scope:key", 1, 60_000, start + 2).allowed).toBe(true);
  });
});

describe("client IP extraction", () => {
  it("uses the first forwarded address", () => {
    const request = new Request("http://localhost:3001/", {
      headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
    });
    expect(getClientIp(request)).toBe("203.0.113.9");
  });

  it("falls back to x-real-ip and then loopback", () => {
    expect(
      getClientIp(new Request("http://localhost:3001/", { headers: { "x-real-ip": "198.51.100.4" } })),
    ).toBe("198.51.100.4");
    expect(getClientIp(new Request("http://localhost:3001/"))).toBe("127.0.0.1");
  });
});
