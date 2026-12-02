import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { EnvelopeInterceptor } from '../common/envelope.interceptor';
import { HealthController } from '../health/health.controller';
import { PayrollController } from '../payroll/payroll.controller';

@Module({
  controllers: [HealthController, PayrollController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor }],
})
export class AppModule {}
