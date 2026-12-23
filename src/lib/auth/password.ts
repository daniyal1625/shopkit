import { hash, verify, type Algorithm } from "@node-rs/argon2";

// `Algorithm` is an ambient const enum, which isolatedModules (Next.js) forbids
// reading at runtime; its Argon2id member is 2.
const ARGON2ID = 2 as Algorithm;

// OWASP-recommended minimum Argon2id profile (19 MiB, 2 iterations, 1 lane).
const ARGON2_OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

/** Valid Argon2id hash of a throwaway value, used to equalize timing for unknown emails. */
export const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$gxdxBRdeIaKWPtlEGUgw1A$P1Lr6EfntFkxjZ/zU042iTcWMWzzCRWa+uiqzsMSIkY";

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(
  passwordHash: string,
  password: string,
): Promise<boolean> {
  try {
    return await verify(passwordHash, password, {
      algorithm: ARGON2ID,
    });
  } catch {
    return false;
  }
}

export async function fakeVerifyPassword(password: string): Promise<void> {
  await verifyPassword(DUMMY_PASSWORD_HASH, password);
}
