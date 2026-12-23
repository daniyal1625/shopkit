export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://shopkit:shopkit@localhost:5434/shopkit_test";

export const TEST_APP_URL = "http://localhost:3001";
export const TEST_WEBHOOK_SECRET = "shopkit-test-webhook-secret-9f4c2a7e1b6d";
export const TEST_SESSION_SECRET =
  "shopkit-test-session-secret-3a8e5c1f7b2d9046c4e1a8f3b7d2c5e9";

/** Points the app at the isolated test database and deterministic secrets. */
export function configureTestEnv(): void {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.APP_URL = TEST_APP_URL;
  delete process.env.INTERNAL_APP_URL;
  process.env.SESSION_SECRET = TEST_SESSION_SECRET;
  process.env.MOCK_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
  process.env.PAYMENT_PROVIDER = "mock";
  process.env.PAYMENT_SESSION_TTL_SECONDS = "1800";
  process.env.UPLOAD_DIR = "./data/test-uploads";
}
