import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional } from 'class-validator'

export class SubordinatesQueryDto {
  @ApiPropertyOptional({
    enum: ['direct', 'all'],
    default: 'direct',
    description: 'direct: only Entities directly below. all: every Entity below, at any depth.',
  })
  @IsOptional()
  @IsIn(['direct', 'all'])
  scope?: 'direct' | 'all'
}
