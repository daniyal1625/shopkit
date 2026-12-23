import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { paymentSessions } from "@/db/schema";
import { getAppUrl, getInternalBaseUrl, getServerEnv } from "@/lib/env";
import {
  isKnownPaymentEventType,
  PaymentProviderError,
  WebhookVerificationError,
  type CreatePaymentSessionInput,
  type KnownPaymentEventType,
  type PaymentProvider,
  type PaymentSessionResult,
  type PaymentWebhookEvent,
  type RefundInput,
  type RefundResult,
} from "./types";

export const MOCK_PROVIDER_NAME = "mock";
const SIGNATURE_TOLERANCE_SECONDS = 300;

export type MockCardScenario = {
  outcome: "succeed" | "decline" | "insufficient_funds";
  label: string;
};

export const MOCK_TEST_CARDS: Record<string, MockCardScenario> = {
  "4242424242424242": { outcome: "succeed", label: "Payment approved" },
  "4000000000000002": { outcome: "decline", label: "Card declined" },
  "4000000000009995": { outcome: "insufficient_funds", label: "Insufficient funds" },
};

export function normalizeCardNumber(cardNumber: string): string {
  return cardNumber.replace(/[\s-]/g, "");
}

export function resolveMockCard(cardNumber: string): MockCardScenario | null {
  return MOCK_TEST_CARDS[normalizeCardNumber(cardNumber)] ?? null;
}

export class MockPaymentError extends PaymentProviderError {}

const envelopeSchema = z
  .object({
    id: z.string().min(8).max(120).regex(/^[A-Za-z0-9_.:-]+$/),
    type: z.string().min(3).max(64).regex(/^[a-z0-9_.]+$/),
    createdAt: z.string().datetime(),
    data: z
      .object({
        sessionId: z.string().min(8).max(120).optional(),
        amountMinor: z.number().int().positive().optional(),
        currency: z.string().length(3).optional(),
        failureCode: z.string().max(60).optional(),
        failureMessage: z.string().max(200).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

/** HMAC-SHA256 over `${timestamp}.${rawBody}`, Stripe-style signed payload. */
export function computeWebhookSignature(
  secret: string,
  timestamp: number | string,
  rawBody: string,
): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function buildSignatureHeader(
  secret: string,
  timestamp: number | string,
  rawBody: string,
): string {
  return `t=${timestamp},v1=${computeWebhookSignature(secret, timestamp, rawBody)}`;
}

function parseSignatureHeader(header: string): { timestamp: number; signature: string } | null {
  let timestamp: number | null = null;
  let signature: string | null = null;
  for (const part of header.split(",")) {
    const [rawKey, ...rest] = part.trim().split("=");
    const value = rest.join("=");
    if (rawKey === "t" && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    if (rawKey === "v1" && /^[a-f0-9]{64}$/i.test(value)) signature = value.toLowerCase();
  }
  if (timestamp === null || signature === null) return null;
  return { timestamp, signature };
}

export class MockPaymentProvider implements PaymentProvider {
  readonly name = MOCK_PROVIDER_NAME;

  async createSession(input: CreatePaymentSessionInput): Promise<PaymentSessionResult> {
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new MockPaymentError("INVALID_AMOUNT", "Payment amount must be a positive integer");
    }
    if (!(input.expiresAt instanceof Date) || Number.isNaN(input.expiresAt.getTime())) {
      throw new MockPaymentError("INVALID_EXPIRY", "Payment session expiry is invalid");
    }

    const providerSessionId = `mps_${randomBytes(24).toString("base64url")}`;
    await getDb().insert(paymentSessions).values({
      orderId: input.orderId,
      provider: this.name,
      providerSessionId,
      amountMinor: input.amountMinor,
      currency: input.currency,
      status: "pending",
      returnUrl: input.returnUrl,
      expiresAt: input.expiresAt,
    });

    return {
      provider: this.name,
      providerSessionId,
      redirectUrl: getAppUrl(`/mock-pay/${providerSessionId}`),
      expiresAt: input.expiresAt,
    };
  }

  verifyWebhook(rawBody: string, signatureHeader: string | null): PaymentWebhookEvent {
    if (!signatureHeader) {
      throw new WebhookVerificationError("Missing webhook signature");
    }
    const parsedHeader = parseSignatureHeader(signatureHeader);
    if (!parsedHeader) {
      throw new WebhookVerificationError("Malformed webhook signature header");
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSeconds - parsedHeader.timestamp) > SIGNATURE_TOLERANCE_SECONDS) {
      throw new WebhookVerificationError("Webhook timestamp is outside the allowed window");
    }

    const expectedHex = computeWebhookSignature(
      getServerEnv().MOCK_WEBHOOK_SECRET,
      parsedHeader.timestamp,
      rawBody,
    );
    const expected = Buffer.from(expectedHex, "hex");
    const received = Buffer.from(parsedHeader.signature, "hex");
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
      throw new WebhookVerificationError("Invalid webhook signature");
    }

    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      throw new WebhookVerificationError("Webhook body is not valid JSON");
    }

    const parsed = envelopeSchema.safeParse(json);
    if (!parsed.success) {
      throw new WebhookVerificationError("Webhook payload is malformed");
    }

    const data = parsed.data.data ?? {};
    if (isKnownPaymentEventType(parsed.data.type) && !data.sessionId) {
      throw new WebhookVerificationError("Webhook payload is missing session data");
    }

    return {
      id: parsed.data.id,
      type: parsed.data.type,
      provider: this.name,
      createdAt: parsed.data.createdAt,
      data: {
        sessionId: data.sessionId,
        amountMinor: data.amountMinor,
        currency: data.currency,
        failureCode: data.failureCode,
        failureMessage: data.failureMessage,
      },
    };
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new MockPaymentError("INVALID_REFUND_AMOUNT", "Refund amount must be positive");
    }
    // Deterministic id makes refunds idempotent for the same key, like a real PSP.
    const digest = createHash("sha256")
      .update(`${input.idempotencyKey}:${input.amountMinor}:${input.currency}`)
      .digest("hex")
      .slice(0, 20);
    return {
      refundId: `mrf_${digest}`,
      provider: this.name,
      status: "succeeded",
      amountMinor: input.amountMinor,
      currency: input.currency,
    };
  }

  private buildEvent(
    type: KnownPaymentEventType,
    data: PaymentWebhookEvent["data"],
    eventId?: string,
  ): PaymentWebhookEvent {
    return {
      id: eventId ?? `evt_${randomBytes(16).toString("hex")}`,
      type,
      provider: this.name,
      createdAt: new Date().toISOString(),
      data,
    };
  }

  private webhookTarget(): string {
    // Fixed path on a configured app URL. Never derived from request input.
    return new URL("/api/webhooks/payments", `${getInternalBaseUrl()}/`).toString();
  }

  async deliverEvent(event: PaymentWebhookEvent, webhookUrl = this.webhookTarget()): Promise<Response> {
    const allowedOrigins = new Set([
      new URL(getInternalBaseUrl()).origin,
      new URL(getAppUrl()).origin,
    ]);
    const target = new URL(webhookUrl);
    if (!allowedOrigins.has(target.origin)) {
      throw new MockPaymentError("INVALID_WEBHOOK_TARGET", "Webhook target is not allowed");
    }

    const body = JSON.stringify(event);
    const timestamp = Math.floor(Date.now() / 1000);
    return fetch(target, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-shopkit-signature": buildSignatureHeader(
          getServerEnv().MOCK_WEBHOOK_SECRET,
          timestamp,
          body,
        ),
        "x-shopkit-event-id": event.id,
        "user-agent": "ShopKit-MockPSP/1.0",
      },
      body,
      cache: "no-store",
    });
  }

  private async deliverSimulationEvent(event: PaymentWebhookEvent): Promise<void> {
    let response: Response;
    try {
      response = await this.deliverEvent(event);
    } catch (error) {
      if (error instanceof MockPaymentError) throw error;
      throw new MockPaymentError(
        "WEBHOOK_DELIVERY_FAILED",
        "The mock provider could not reach the storefront webhook.",
      );
    }
    if (!response.ok) {
      throw new MockPaymentError(
        "WEBHOOK_DELIVERY_FAILED",
        `The storefront webhook rejected the event (HTTP ${response.status}).`,
      );
    }
  }

  private async getSession(providerSessionId: string) {
    const [session] = await getDb()
      .select()
      .from(paymentSessions)
      .where(eq(paymentSessions.providerSessionId, providerSessionId))
      .limit(1);
    return session ?? null;
  }

  async simulatePayment(
    providerSessionId: string,
    cardNumber: string,
  ): Promise<{ type: KnownPaymentEventType; alreadyProcessed: boolean }> {
    const session = await this.getSession(providerSessionId);
    if (!session || session.provider !== this.name) {
      throw new MockPaymentError("SESSION_NOT_FOUND", "Payment session not found", 404);
    }
    if (session.status !== "pending") {
      return { type: "payment.succeeded", alreadyProcessed: true };
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      await this.deliverSimulationEvent(
        this.buildEvent("payment.expired", {
          sessionId: session.providerSessionId,
          amountMinor: session.amountMinor,
          currency: session.currency,
        }),
      );
      return { type: "payment.expired", alreadyProcessed: false };
    }

    const scenario = resolveMockCard(cardNumber);
    if (!scenario) {
      throw new MockPaymentError(
        "UNKNOWN_TEST_CARD",
        "Use one of the demo test card numbers shown on this page. No real cards are accepted.",
        422,
      );
    }

    if (scenario.outcome === "succeed") {
      const event = this.buildEvent("payment.succeeded", {
        sessionId: session.providerSessionId,
        amountMinor: session.amountMinor,
        currency: session.currency,
      });
      await this.deliverSimulationEvent(event);
      return { type: "payment.succeeded", alreadyProcessed: false };
    }

    const failed = scenario.outcome === "insufficient_funds";
    const event = this.buildEvent("payment.failed", {
      sessionId: session.providerSessionId,
      amountMinor: session.amountMinor,
      currency: session.currency,
      failureCode: failed ? "insufficient_funds" : "card_declined",
      failureMessage: failed
        ? "The card has insufficient funds (demo scenario)."
        : "The card was declined by the issuer (demo scenario).",
    });
    await this.deliverSimulationEvent(event);
    return { type: "payment.failed", alreadyProcessed: false };
  }

  async simulateCancel(
    providerSessionId: string,
  ): Promise<{ alreadyProcessed: boolean }> {
    const session = await this.getSession(providerSessionId);
    if (!session || session.provider !== this.name) {
      throw new MockPaymentError("SESSION_NOT_FOUND", "Payment session not found", 404);
    }
    if (session.status !== "pending") return { alreadyProcessed: true };

    await this.deliverSimulationEvent(
      this.buildEvent("payment.cancelled", {
        sessionId: session.providerSessionId,
        amountMinor: session.amountMinor,
        currency: session.currency,
      }),
    );
    return { alreadyProcessed: false };
  }

  async simulateExpiry(
    providerSessionId: string,
  ): Promise<{ alreadyProcessed: boolean }> {
    const session = await this.getSession(providerSessionId);
    if (!session || session.provider !== this.name) {
      throw new MockPaymentError("SESSION_NOT_FOUND", "Payment session not found", 404);
    }
    if (session.status !== "pending") return { alreadyProcessed: true };

    await this.deliverSimulationEvent(
      this.buildEvent("payment.expired", {
        sessionId: session.providerSessionId,
        amountMinor: session.amountMinor,
        currency: session.currency,
      }),
    );
    return { alreadyProcessed: false };
  }
}
