import { describe, expect, it } from "vitest";
import {
  MockPaymentProvider,
  buildSignatureHeader,
  computeWebhookSignature,
} from "@/lib/payments/mock-provider";
import { WebhookVerificationError } from "@/lib/payments/types";
import { TEST_WEBHOOK_SECRET } from "../test-env";

const provider = new MockPaymentProvider();

function eventBody(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    id: "evt_0123456789abcdef",
    type: "payment.succeeded",
    provider: "mock",
    createdAt: "2026-01-15T12:00:00.000Z",
    data: {
      sessionId: "mps_abcdefghijklmnopqrstuvwxyz012345",
      amountMinor: 4800,
      currency: "USD",
    },
    ...overrides,
  });
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

describe("webhook signature verification", () => {
  it("accepts a correctly signed raw body", () => {
    const raw = eventBody();
    const timestamp = nowSeconds();
    const header = buildSignatureHeader(TEST_WEBHOOK_SECRET, timestamp, raw);

    const event = provider.verifyWebhook(raw, header);
    expect(event.id).toBe("evt_0123456789abcdef");
    expect(event.type).toBe("payment.succeeded");
    expect(event.provider).toBe("mock");
    expect(event.data.sessionId).toBe("mps_abcdefghijklmnopqrstuvwxyz012345");
    expect(event.data.amountMinor).toBe(4800);
    expect(event.data.currency).toBe("USD");
  });

  it("rejects a missing signature header", () => {
    expect(() => provider.verifyWebhook(eventBody(), null)).toThrow(WebhookVerificationError);
  });

  it.each([
    "",
    "garbage",
    "t=abc,v1=deadbeef",
    "v1=0000000000000000000000000000000000000000000000000000000000000000",
    "t=123",
  ])("rejects malformed signature header %j", (header) => {
    expect(() => provider.verifyWebhook(eventBody(), header)).toThrow(WebhookVerificationError);
  });

  it("rejects a tampered body even with the original signature", () => {
    const raw = eventBody();
    const timestamp = nowSeconds();
    const header = buildSignatureHeader(TEST_WEBHOOK_SECRET, timestamp, raw);
    const tampered = raw.replace('"amountMinor":4800', '"amountMinor":1');
    expect(tampered).not.toBe(raw);

    expect(() => provider.verifyWebhook(tampered, header)).toThrow(WebhookVerificationError);
  });

  it("rejects semantic changes that keep valid JSON", () => {
    const raw = eventBody();
    const timestamp = nowSeconds();
    const header = buildSignatureHeader(TEST_WEBHOOK_SECRET, timestamp, raw);
    const expanded = JSON.stringify({ ...JSON.parse(raw), type: "payment.failed" });
    expect(() => provider.verifyWebhook(expanded, header)).toThrow(WebhookVerificationError);
  });

  it("rejects a signature made with the wrong secret", () => {
    const raw = eventBody();
    const header = buildSignatureHeader("wrong-secret-value", nowSeconds(), raw);
    expect(() => provider.verifyWebhook(raw, header)).toThrow(WebhookVerificationError);
  });

  it("rejects timestamps outside the tolerance window", () => {
    const raw = eventBody();
    const stale = nowSeconds() - 301;
    expect(() =>
      provider.verifyWebhook(raw, buildSignatureHeader(TEST_WEBHOOK_SECRET, stale, raw)),
    ).toThrow(WebhookVerificationError);

    const future = nowSeconds() + 301;
    expect(() =>
      provider.verifyWebhook(raw, buildSignatureHeader(TEST_WEBHOOK_SECRET, future, raw)),
    ).toThrow(WebhookVerificationError);
  });

  it("accepts timestamps just inside the tolerance window", () => {
    const raw = eventBody();
    const recent = nowSeconds() - 120;
    const event = provider.verifyWebhook(
      raw,
      buildSignatureHeader(TEST_WEBHOOK_SECRET, recent, raw),
    );
    expect(event.type).toBe("payment.succeeded");
  });

  it("signs the exact timestamp and raw body pair", () => {
    const raw = eventBody();
    const timestamp = nowSeconds();
    const header = buildSignatureHeader(TEST_WEBHOOK_SECRET, timestamp, raw);
    expect(header).toBe(
      `t=${timestamp},v1=${computeWebhookSignature(TEST_WEBHOOK_SECRET, timestamp, raw)}`,
    );
  });

  it("rejects signed payloads that are not valid JSON or have the wrong shape", () => {
    const timestamp = nowSeconds();
    const notJson = "not json at all";
    expect(() =>
      provider.verifyWebhook(notJson, buildSignatureHeader(TEST_WEBHOOK_SECRET, timestamp, notJson)),
    ).toThrow(WebhookVerificationError);

    const missingId = JSON.stringify({ type: "payment.succeeded", data: { sessionId: "mps_1234567890abcdef" } });
    expect(() =>
      provider.verifyWebhook(
        missingId,
        buildSignatureHeader(TEST_WEBHOOK_SECRET, timestamp, missingId),
      ),
    ).toThrow(WebhookVerificationError);
  });

  it("requires session data for known event types", () => {
    const raw = eventBody({ data: { amountMinor: 4800 } });
    const header = buildSignatureHeader(TEST_WEBHOOK_SECRET, nowSeconds(), raw);
    expect(() => provider.verifyWebhook(raw, header)).toThrow(WebhookVerificationError);
  });

  it("accepts signed unknown event types for forward compatibility", () => {
    const raw = JSON.stringify({
      id: "evt_unknown_event_1",
      type: "payment.disputed",
      provider: "mock",
      createdAt: "2026-01-15T12:00:00.000Z",
      data: {},
    });
    const header = buildSignatureHeader(TEST_WEBHOOK_SECRET, nowSeconds(), raw);
    const event = provider.verifyWebhook(raw, header);
    expect(event.type).toBe("payment.disputed");
  });

  it("carries failure details through verification", () => {
    const raw = JSON.stringify({
      id: "evt_failed_1",
      type: "payment.failed",
      provider: "mock",
      createdAt: "2026-01-15T12:00:00.000Z",
      data: {
        sessionId: "mps_abcdefghijklmnopqrstuvwxyz012345",
        failureCode: "card_declined",
        failureMessage: "The card was declined by the issuer (demo scenario).",
      },
    });
    const header = buildSignatureHeader(TEST_WEBHOOK_SECRET, nowSeconds(), raw);
    const event = provider.verifyWebhook(raw, header);
    expect(event.data.failureCode).toBe("card_declined");
    expect(event.data.failureMessage).toContain("declined");
  });
});
