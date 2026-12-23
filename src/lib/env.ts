import { z } from "zod";

const placeholderPattern =
  /(replace[-_ ]?with|change[-_ ]?me|placeholder|your[-_ ]?(secret|password|webhook)|ci-only)/i;

const optionalUrl = z.preprocess(
  (value) => (value === "" || value === undefined ? undefined : value),
  z.string().url().optional(),
);

const envSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .refine(
      (value) => value.startsWith("postgres://") || value.startsWith("postgresql://"),
      "DATABASE_URL must be a PostgreSQL connection string",
    ),
  APP_URL: z.string().url(),
  INTERNAL_APP_URL: optionalUrl,
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  MOCK_WEBHOOK_SECRET: z
    .string()
    .min(16, "MOCK_WEBHOOK_SECRET must be at least 16 characters"),
  PAYMENT_PROVIDER: z.enum(["mock"]).default("mock"),
  PAYMENT_SESSION_TTL_SECONDS: z.coerce.number().int().min(5).max(86400).default(1800),
  UPLOAD_DIR: z.string().min(1).default("./data/uploads"),
});

export type ServerEnv = z.infer<typeof envSchema>;

let cached: { key: string; env: ServerEnv } | null = null;

function rawKey(): string {
  return [
    process.env.DATABASE_URL,
    process.env.APP_URL,
    process.env.INTERNAL_APP_URL,
    process.env.SESSION_SECRET,
    process.env.MOCK_WEBHOOK_SECRET,
    process.env.PAYMENT_PROVIDER,
    process.env.PAYMENT_SESSION_TTL_SECONDS,
    process.env.UPLOAD_DIR,
  ].join("|");
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");
}

export function getServerEnv(): ServerEnv {
  const key = rawKey();
  if (cached && cached.key === key) return cached.env;

  const parsed = envSchema.safeParse({
    DATABASE_URL: process.env.DATABASE_URL,
    APP_URL: process.env.APP_URL,
    INTERNAL_APP_URL: process.env.INTERNAL_APP_URL,
    SESSION_SECRET: process.env.SESSION_SECRET,
    MOCK_WEBHOOK_SECRET: process.env.MOCK_WEBHOOK_SECRET,
    PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER,
    PAYMENT_SESSION_TTL_SECONDS: process.env.PAYMENT_SESSION_TTL_SECONDS,
    UPLOAD_DIR: process.env.UPLOAD_DIR,
  });

  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${formatIssues(parsed.error)}`);
  }

  const env: ServerEnv = {
    ...parsed.data,
    APP_URL: parsed.data.APP_URL.replace(/\/+$/, ""),
    INTERNAL_APP_URL: parsed.data.INTERNAL_APP_URL?.replace(/\/+$/, ""),
  };

  cached = { key, env };
  return env;
}

export function getAppUrl(path = "/"): string {
  return new URL(path, `${getServerEnv().APP_URL}/`).toString();
}

export function getInternalBaseUrl(): string {
  const env = getServerEnv();
  return env.INTERNAL_APP_URL ?? env.APP_URL;
}

export function isPlaceholderSecret(value: string): boolean {
  return placeholderPattern.test(value);
}

/**
 * Called from instrumentation at server boot. In production, placeholder or
 * missing secrets are a hard failure instead of a silent insecure default.
 */
export function assertProductionEnv(): void {
  const env = getServerEnv();
  if (process.env.NODE_ENV !== "production") return;

  for (const key of ["SESSION_SECRET", "MOCK_WEBHOOK_SECRET"] as const) {
    if (isPlaceholderSecret(env[key])) {
      throw new Error(
        `Refusing to start in production: ${key} still contains a placeholder value`,
      );
    }
  }

  const appUrl = new URL(env.APP_URL);
  const isLocal = appUrl.hostname === "localhost" || appUrl.hostname === "127.0.0.1";
  if (appUrl.protocol !== "https:" && !isLocal) {
    throw new Error("Refusing to start in production: APP_URL must use https");
  }
}

export function resetEnvCacheForTests(): void {
  cached = null;
}
