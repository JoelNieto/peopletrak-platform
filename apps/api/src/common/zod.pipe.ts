import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/** Validates and parses a body or query with a zod schema; 400 with field errors otherwise. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: 'Revisa los datos marcados.',
      fields: Object.fromEntries(
        result.error.issues.map((i) => [i.path.join('.') || '_', i.message]),
      ),
    });
  }
}
