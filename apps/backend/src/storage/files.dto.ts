import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Length, Max, Min } from 'class-validator';

export class DirectUploadStartDto {
  @ApiProperty({ example: 'lecture-1.mp4' })
  @IsString()
  @Length(3, 200)
  fileName!: string;

  @ApiProperty({ example: 52428800 })
  @IsInt()
  @Min(1)
  @Max(1024 * 1024 * 1024)
  sizeBytes!: number;
}

export class DirectUploadCompleteDto {
  @ApiProperty()
  @IsString()
  @Length(20, 700)
  ticket!: string;

  @ApiProperty({ example: 'lecture-1.mp4' })
  @IsString()
  @Length(3, 200)
  fileName!: string;
}
