import { Module } from '@nestjs/common';
import { AssessmentsService } from './assessments.service';
import { AssignmentsService } from './assignments.service';
import { ContentService } from './content.service';
import { LecturesService } from './lectures.service';
import { LmsScope } from './lms-scope';
import { LmsStaffController } from './lms-staff.controller';
import { CertificateVerifyController, LmsStudentController } from './lms-student.controller';
import { ProgressService } from './progress.service';
import { QuestionsService } from './questions.service';
import { LmsReportsService } from './reports.service';

/** Phase 8: Learning Management System (content, question bank, tests, quizzes, assignments, progress, certificates) */
@Module({
  controllers: [CertificateVerifyController, LmsStudentController, LmsStaffController],
  providers: [
    LmsScope,
    ContentService,
    LecturesService,
    QuestionsService,
    AssessmentsService,
    AssignmentsService,
    ProgressService,
    LmsReportsService,
  ],
})
export class LmsModule {}
