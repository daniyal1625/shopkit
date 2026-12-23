/**
 * Drizzle wraps node-postgres errors in a `DrizzleQueryError` whose `cause`
 * carries the SQLSTATE `code`. Walk the cause chain to find it.
 */
export function pgErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === "object" && current !== null; depth += 1) {
    if ("code" in current) {
      const code = (current as { code?: unknown }).code;
      if (typeof code === "string") return code;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}
