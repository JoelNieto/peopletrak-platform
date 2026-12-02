import { Public } from '../auth/request-context';
import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Post,
} from '@nestjs/common';
import {
  type DecimoInput,
  type RegularPayslipInput,
  LegalTableError,
  PANAMA_TABLES,
  calculateDecimoPartida,
  calculateRegularPayslip,
} from '@peopletrak/payroll-engine';

/**
 * Stateless calculation previews over the engine. Uses the seed legal tables;
 * once persistence lands, tables come from `legal_table_versions`.
 */
@Public()
@Controller('payroll/preview')
export class PayrollController {
  @Post('regular')
  @HttpCode(200)
  regular(@Body() input: RegularPayslipInput) {
    return this.run(() => calculateRegularPayslip(input, PANAMA_TABLES));
  }

  @Post('decimo')
  @HttpCode(200)
  decimo(@Body() input: DecimoInput) {
    return this.run(() => calculateDecimoPartida(input, PANAMA_TABLES));
  }

  private run<T>(fn: () => T): T {
    try {
      return fn();
    } catch (err) {
      if (err instanceof LegalTableError || err instanceof Error) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }
  }
}
