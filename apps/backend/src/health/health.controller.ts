import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../common/decorators';
import { PrismaService } from '../database/prisma.service';

@ApiTags('Health')
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'API aur database chal rahe hain ya nahi (public)' })
  @ApiOkResponse({ description: 'API + database up' })
  @ApiServiceUnavailableResponse({ description: 'Database down' })
  async check() {
    const dbUp = await this.prisma.ping();
    if (!dbUp) {
      throw new ServiceUnavailableException({
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database not reachable',
      });
    }
    return {
      data: {
        status: 'ok',
        database: 'up',
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
