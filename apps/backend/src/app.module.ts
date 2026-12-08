import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaService } from './database/prisma.service';
import { DbThrottlerStorage } from './common/db-throttler.storage';
import { AccessModule } from './access/access.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BranchesModule } from './branches/branches.module';
import { InstituteModule } from './institute/institute.module';
import { StaffModule } from './staff/staff.module';
import { MessagingModule } from './messaging/messaging.module';
import { ActionOtpModule } from './action-otp/action-otp.module';
import { StorageModule } from './storage/storage.module';
import { UsersModule } from './users/users.module';
import { StudentsModule } from './students/students.module';
import { AcademicModule } from './batches/academic.module';
import { FeesModule } from './fees/fees.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ReportsModule } from './reports/reports.module';
import { AttendanceModule } from './attendance/attendance.module';
import { OperationsModule } from './operations/operations.module';
import { AdmissionsModule } from './admissions/admissions.module';
import { StudentAppModule } from './student-app/student-app.module';
import { TrainerAppModule } from './trainer-app/trainer-app.module';
import { LmsModule } from './lms/lms.module';
import { FinanceModule } from './finance/finance.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { PermissionsGuard } from './auth/guards/permissions.guard';
import { SwThrottlerGuard } from './auth/guards/sw-throttler.guard';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { RequestIdMiddleware } from './common/request-id.middleware';
import { type Env, validateEnv } from './config/env';
import { DatabaseModule } from './database/database.module';
import { DeveloperModule } from './developer/developer.module';
import { HealthModule } from './health/health.module';
import { SchedulerModule } from './scheduler/scheduler.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      // Jest khud NODE_ENV=test set karta hai -> tests hamesha alag test database use karte hain
      envFilePath: process.env.NODE_ENV === 'test' ? '.env.test' : '.env',
      validate: validateEnv,
    }),
    // Default: THROTTLE_DEFAULT_LIMIT (120) requests / minute per IP. Auth routes par alag (kam) limit.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, PrismaService],
      useFactory: (config: ConfigService<Env, true>, prisma: PrismaService) => ({
        // Serverless (Vercel) / kai instances: ginti DB mein; ek local server: memory (tez)
        ...(config.get('RATE_LIMIT_STORE', { infer: true }) === 'db'
          ? { storage: new DbThrottlerStorage(prisma) }
          : {}),
        throttlers: [
          {
            name: 'default',
            ttl: 60_000,
            limit: config.get('THROTTLE_DEFAULT_LIMIT', { infer: true }),
          },
        ],
      }),
    }),
    DatabaseModule,
    AuditModule,
    AccessModule,
    AuthModule,
    HealthModule,
    InstituteModule,
    BranchesModule,
    StaffModule,
    MessagingModule,
    ActionOtpModule,
    StorageModule,
    UsersModule,
    StudentsModule,
    AcademicModule,
    FeesModule,
    NotificationsModule,
    ReportsModule,
    AttendanceModule,
    OperationsModule,
    AdmissionsModule,
    StudentAppModule,
    TrainerAppModule,
    DeveloperModule,
    LmsModule,
    FinanceModule,
    SchedulerModule,
  ],
  providers: [
    // Order zaroori hai: rate limit -> login check -> permission check
    { provide: APP_GUARD, useClass: SwThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*path');
  }
}
