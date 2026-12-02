import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { Database } from '@peopletrak/db';
import { APP_CONFIG, type AppConfig } from '../config';
import { DB } from '../db/db.module';
import { AUTH, createAuth } from './auth';
import { AuthGuard } from './auth.guard';
import { MembershipsService } from './memberships.service';

@Global()
@Module({
  providers: [
    {
      provide: AUTH,
      inject: [DB, APP_CONFIG],
      useFactory: (db: Database, config: AppConfig) => createAuth(db, config),
    },
    MembershipsService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [AUTH, MembershipsService],
})
export class AuthModule {}
