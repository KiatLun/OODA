import { ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional } from 'class-validator'
import { SUBORDINATE_SCOPES, SubordinateScope } from '../subordinate'

export class SubordinatesQueryDto {
  @ApiPropertyOptional({
    enum: SUBORDINATE_SCOPES,
    default: 'direct',
    description: 'direct: only Entities directly below. all: every Entity below, at any depth.',
  })
  @IsOptional()
  @IsIn(SUBORDINATE_SCOPES)
  scope?: SubordinateScope
}
