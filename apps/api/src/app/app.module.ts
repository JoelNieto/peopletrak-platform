import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { ArchivedCompanyFilter } from '../common/archived-company.filter';
import { AuditService } from '../common/audit.service';
import { EnvelopeInterceptor } from '../common/envelope.interceptor';
import { FIELD_CRYPTO, FieldCrypto } from '../common/field-crypto';
import { CompaniesController } from '../companies/companies.controller';
import { CompaniesService } from '../companies/companies.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbModule } from '../db/db.module';
import { EmailService } from '../email/email.service';
import { EmployeesController } from '../employees/employees.controller';
import { EmployeesService } from '../employees/employees.service';
import { AbsencesController } from '../absences/absences.controller';
import { AbsencesService } from '../absences/absences.service';
import { VacationsController } from '../absences/vacations.controller';
import { VacationsService } from '../absences/vacations.service';
import { RecurringDeductionsController } from '../employees/recurring-deductions.controller';
import { RecurringDeductionsService } from '../employees/recurring-deductions.service';
import { SalaryService } from '../employees/salary.service';
import { EmployeeImportController } from '../employees/import/import.controller';
import { EmployeeImportService } from '../employees/import/import.service';
import { HealthController } from '../health/health.controller';
import { MeController } from '../me/me.controller';
import {
  InvitationsController,
  MembersController,
} from '../members/members.controller';
import { MembersService } from '../members/members.service';
import { OrganizationController } from '../organization/organization.controller';
import { OrganizationService } from '../organization/organization.service';
import { PayrollNoveltiesController } from '../payroll/payroll-novelties.controller';
import { PayrollNoveltiesService } from '../payroll/payroll-novelties.service';
import { PayrollController } from '../payroll/payroll.controller';
import {
  CompanyPayrollRunsController,
  PayrollRunsController,
} from '../payroll/payroll-runs.controller';
import { PayrollRunsService } from '../payroll/payroll-runs.service';
import { PayrollOutputsController } from '../payroll/outputs/payroll-outputs.controller';
import {
  DecimoProvisionController,
  DecimoProvisionService,
} from '../payroll/decimo-provision';
import { PayrollOutputsService } from '../payroll/outputs/payroll-outputs.service';
import { OBJECT_STORAGE, storageFromConfig } from '../storage/object-storage';
import { ConfigModule } from './config.module';

@Module({
  imports: [ConfigModule, DbModule, AuthModule],
  controllers: [
    HealthController,
    MembersController,
    InvitationsController,
    MeController,
    CompaniesController,
    EmployeeImportController,
    EmployeesController,
    RecurringDeductionsController,
    AbsencesController,
    VacationsController,
    PayrollController,
    CompanyPayrollRunsController,
    PayrollRunsController,
    PayrollNoveltiesController,
    PayrollOutputsController,
    DecimoProvisionController,
    OrganizationController,
  ],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
    { provide: APP_FILTER, useClass: ArchivedCompanyFilter },
    {
      provide: FIELD_CRYPTO,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new FieldCrypto(config.PEOPLETRAK_DATA_KEY),
    },
    {
      provide: OBJECT_STORAGE,
      inject: [APP_CONFIG],
      useFactory: storageFromConfig,
    },
    AuditService,
    CompaniesService,
    EmployeesService,
    SalaryService,
    RecurringDeductionsService,
    AbsencesService,
    VacationsService,
    MembersService,
    EmployeeImportService,
    EmailService,
    PayrollRunsService,
    PayrollNoveltiesService,
    PayrollOutputsService,
    DecimoProvisionService,
    OrganizationService,
  ],
})
export class AppModule {}
