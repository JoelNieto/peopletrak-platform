import {
  StreamableFile,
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
 * paginated lists. Extra fields next to `items` (facets, counts) go to `meta`.
 */
@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((value) =>
        value instanceof StreamableFile
          ? value // file downloads are not wrapped
          : isPaginated(value)
            ? (({ items, ...meta }) => ({ data: items, meta }))(value)
            : { data: value },
      ),
    );
  }
}
