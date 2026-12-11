import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class ImportCountsDto {
  @ApiProperty({ example: 2, description: 'Rows whose ID was new' })
  created!: number

  @ApiProperty({ example: 1, description: 'Rows that changed an existing node' })
  updated!: number

  @ApiProperty({ example: 7, description: 'Rows that matched what was already there' })
  unchanged!: number
}

/** Counts for each uploaded file; a file that wasn't uploaded is left out. */
export class ImportSummaryDto {
  @ApiPropertyOptional({ type: ImportCountsDto })
  entities?: ImportCountsDto

  @ApiPropertyOptional({ type: ImportCountsDto })
  capabilities?: ImportCountsDto

  @ApiPropertyOptional({
    type: ImportCountsDto,
    description: 'Superiors: created = first superior, updated = moved to a new superior',
  })
  relationships?: ImportCountsDto

  @ApiPropertyOptional({
    type: ImportCountsDto,
    description: 'Entity–Capability links; never updated',
  })
  entityCapabilities?: ImportCountsDto
}
