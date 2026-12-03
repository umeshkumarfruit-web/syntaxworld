import { Module } from '@nestjs/common';
import { MyProfileController, StudentsController } from './students.controller';
import { StudentPurgeService } from './student-purge.service';
import { StudentsService } from './students.service';

@Module({
  controllers: [StudentsController, MyProfileController],
  providers: [StudentsService, StudentPurgeService],
  exports: [StudentsService],
})
export class StudentsModule {}
