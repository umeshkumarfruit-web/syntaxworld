import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators';
import { JobRunner } from './job-runner.service';

@ApiTags('System')
@ApiBearerAuth('access-token')
@Controller('system')
export class SystemController {
  constructor(private readonly runner: JobRunner) {}

  @RequirePermissions('system.jobs.read')
  @Get('jobs')
  @ApiOperation({ summary: 'Scheduled jobs: last success, last failure, last 20 runs (SA only)' })
  async jobs() {
    return { data: await this.runner.overview() };
  }
}
