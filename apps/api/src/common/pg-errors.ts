/** Drizzle wraps driver errors; look for the PostgreSQL SQLSTATE on the error or its cause. */
export function pgCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } } | undefined;
  return e?.code ?? e?.cause?.code;
}

export const isUniqueViolation = (err: unknown) => pgCode(err) === '23505';
