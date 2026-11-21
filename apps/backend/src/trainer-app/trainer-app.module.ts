import { Module } from '@nestjs/common';
import { TrainerMeController } from './trainer-app.controller';
import { TrainerAppService } from './trainer-app.service';

/** Phase 7: trainer side of the mobile app (profile + dashboard summary) */
@Module({
  controllers: [TrainerMeController],
  providers: [TrainerAppService],
})
export class TrainerAppModule {}
