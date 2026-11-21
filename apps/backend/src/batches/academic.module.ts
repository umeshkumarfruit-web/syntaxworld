import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { FeesModule } from '../fees/fees.module';
import { EnrollmentsController } from '../enrollments/enrollments.controller';
import { EnrollmentsService } from '../enrollments/enrollments.service';
import { BatchesController } from './batches.controller';
import { BatchesService } from './batches.service';

/** Courses, batches, trainer assignment aur enrollments */
@Module({
  imports: [CoursesModule, FeesModule],
  controllers: [BatchesController, EnrollmentsController],
  providers: [BatchesService, EnrollmentsService],
  exports: [BatchesService, EnrollmentsService],
})
export class AcademicModule {}
