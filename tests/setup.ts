import { afterAll, beforeEach } from "vitest";
import { configureTestEnv } from "./test-env";
import { closeDb } from "@/db";
import { resetEnvCacheForTests } from "@/lib/env";
import { resetPaymentProviderForTests } from "@/lib/payments";
import { resetRateLimits } from "@/lib/rate-limit";

configureTestEnv();

beforeEach(() => {
  resetEnvCacheForTests();
  resetPaymentProviderForTests();
  resetRateLimits();
});

afterAll(async () => {
  await closeDb();
});
