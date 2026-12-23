export type CreatePaymentSessionInput = {
  orderId: string;
  orderNumber: string;
  amountMinor: number;
  currency: string;
  customerEmail: string;
  description: string;
  returnUrl: string;
  expiresAt: Date;
  idempotencyKey?: string;
};

export type PaymentSessionResult = {
  provider: string;
  providerSessionId: string;
  redirectUrl: string;
  expiresAt: Date;
};

export type RefundInput = {
  orderId: string;
  orderNumber: string;
  amountMinor: number;
  currency: string;
  idempotencyKey: string;
};

export type RefundResult = {
  refundId: string;
  provider: string;
  status: "succeeded" | "pending" | "failed";
  amountMinor: number;
  currency: string;
};

export type KnownPaymentEventType =
  | "payment.succeeded"
  | "payment.failed"
  | "payment.cancelled"
  | "payment.expired";

export type PaymentEventType = KnownPaymentEventType | (string & {});

const KNOWN_PAYMENT_EVENT_TYPES: ReadonlySet<string> = new Set<KnownPaymentEventType>([
  "payment.succeeded",
  "payment.failed",
  "payment.cancelled",
  "payment.expired",
]);

export function isKnownPaymentEventType(type: string): type is KnownPaymentEventType {
  return KNOWN_PAYMENT_EVENT_TYPES.has(type);
}

export type PaymentWebhookEvent = {
  id: string;
  type: PaymentEventType;
  provider: string;
  createdAt: string;
  data: {
    sessionId?: string;
    amountMinor?: number;
    currency?: string;
    failureCode?: string;
    failureMessage?: string;
  };
};

/**
 * PSP boundary. Swapping in a real provider means implementing these three
 * methods and pointing the webhook route at it; order code stays unchanged.
 */
export interface PaymentProvider {
  readonly name: string;
  createSession(input: CreatePaymentSessionInput): Promise<PaymentSessionResult>;
  verifyWebhook(rawBody: string, signatureHeader: string | null): PaymentWebhookEvent;
  refund(input: RefundInput): Promise<RefundResult>;
}

export class WebhookVerificationError extends Error {
  readonly code = "WEBHOOK_VERIFICATION_FAILED";

  constructor(message = "Invalid webhook signature") {
    super(message);
    this.name = "WebhookVerificationError";
  }
}

export class PaymentProviderError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = "PaymentProviderError";
    this.code = code;
    this.status = status;
  }
}
