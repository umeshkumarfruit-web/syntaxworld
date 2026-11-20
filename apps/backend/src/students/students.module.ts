import { Module } from '@nestjs/common';
import { MyProfileController, StudentsController } from './students.controller';
import { StudentsService } from './students.service';

@Module({
  controllers: [StudentsController, MyProfileController],
  providers: [StudentsService],
  exports: [StudentsService],
})
export class StudentsModule {}
