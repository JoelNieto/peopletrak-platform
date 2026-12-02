/** Drizzle wraps driver errors; look for the PostgreSQL SQLSTATE on the error or its cause. */
export function pgCode(err: unknown): string | undefined {
  const e = err as { code?: string; cause?: { code?: string } } | undefined;
  return e?.code ?? e?.cause?.code;
}

export const isUniqueViolation = (err: unknown) => pgCode(err) === '23505';

/** The message of a RAISE EXCEPTION from a database function (on the error or its cause). */
export function pgMessage(err: unknown): string | undefined {
  const e = err as
    | {
        code?: string;
        message?: string;
        cause?: { code?: string; message?: string };
      }
    | undefined;
  if (e?.cause?.code === 'P0001') return e.cause.message;
  if (e?.code === 'P0001') return e.message;
  return undefined;
}
