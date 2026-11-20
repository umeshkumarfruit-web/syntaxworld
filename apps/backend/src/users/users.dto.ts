import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PageQueryDto } from '../common/pagination';

export class UserListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['staff', 'student'] })
  @IsOptional()
  @IsIn(['staff', 'student'])
  type?: 'staff' | 'student';

  @ApiPropertyOptional({ enum: ['active', 'blocked', 'invited'] })
  @IsOptional()
  @IsIn(['active', 'blocked', 'invited'])
  status?: 'active' | 'blocked' | 'invited';
}
