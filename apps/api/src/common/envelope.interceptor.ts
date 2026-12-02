import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { map, type Observable } from 'rxjs';

/** Paginated list payload: return this from a handler to get `meta` in the envelope. */
export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export function isPaginated(value: unknown): value is Paginated<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as Paginated<unknown>).items) &&
    typeof (value as Paginated<unknown>).total === 'number'
  );
}

/**
 * REST envelope: `{ data }` for a single entity, `{ data: [...], meta }` for
 * paginated lists.
 */
@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((value) =>
        isPaginated(value)
          ? {
              data: value.items,
              meta: {
                page: value.page,
                pageSize: value.pageSize,
                total: value.total,
              },
            }
          : { data: value },
      ),
    );
  }
}
