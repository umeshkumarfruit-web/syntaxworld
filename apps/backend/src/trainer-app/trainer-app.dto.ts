import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, ValidateIf } from 'class-validator';

export class UpdateStaffPhotoDto {
  @ApiProperty({ nullable: true, description: 'Own uploaded image (POST /files), or null to remove' })
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  photoFileId: string | null;
}
