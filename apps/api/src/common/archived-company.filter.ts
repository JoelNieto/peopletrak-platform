import {
  type ArgumentsHost,
  Catch,
  ConflictException,
  type HttpException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { pgMessage } from './pg-errors';

/**
 * The database refuses changes to an archived company, and archiving one
 * that is still in use (#28, migration 0013). Those refusals reach the API as
 * exceptions named by their code; this turns them into 409s with a message.
 */
const ARCHIVE_ERRORS: Record<string, string> = {
  COMPANY_ARCHIVED:
    'La empresa está archivada: solo se puede consultar. Reactívala para hacer cambios.',
  COMPANY_HAS_ACTIVE_EMPLOYEES:
    'La empresa tiene colaboradores activos: liquídalos o trasládalos antes de archivarla.',
  COMPANY_HAS_OPEN_RUNS:
    'La empresa tiene planillas sin pagar: págalas o elimínalas antes de archivarla.',
};

/** The 409 the API gives itself when it sees the company archived first. */
export function companyArchived(): HttpException {
  return new ConflictException({
    code: 'COMPANY_ARCHIVED',
    message: ARCHIVE_ERRORS['COMPANY_ARCHIVED'],
  });
}

/** The 409 for a database archive refusal, or null for any other error. */
export function archiveConflict(err: unknown): HttpException | null {
  const code = pgMessage(err);
  if (!code || !(code in ARCHIVE_ERRORS)) return null;
  return new ConflictException({ code, message: ARCHIVE_ERRORS[code] });
}

@Catch()
export class ArchivedCompanyFilter extends BaseExceptionFilter {
  override catch(exception: unknown, host: ArgumentsHost) {
    super.catch(archiveConflict(exception) ?? exception, host);
  }
}
