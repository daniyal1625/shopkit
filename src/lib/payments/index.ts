import { getServerEnv } from "@/lib/env";
import { MockPaymentProvider } from "./mock-provider";
import type { PaymentProvider } from "./types";

let mockProvider: MockPaymentProvider | null = null;

export function getMockPaymentProvider(): MockPaymentProvider {
  if (!mockProvider) mockProvider = new MockPaymentProvider();
  return mockProvider;
}

export function getPaymentProvider(): PaymentProvider {
  const env = getServerEnv();
  if (env.PAYMENT_PROVIDER === "mock") {
    return getMockPaymentProvider();
  }
  // The env schema only permits `mock` in v1; this guards future additions.
  throw new Error(`Unsupported payment provider: ${env.PAYMENT_PROVIDER}`);
}

export function resetPaymentProviderForTests(): void {
  mockProvider = null;
}

export * from "./types";
