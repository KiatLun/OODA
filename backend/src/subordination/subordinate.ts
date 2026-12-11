import { ApiProperty } from '@nestjs/swagger'
import { Entity } from '../entities/entity'

/** An Entity below another, with the ID of the Entity directly above it. */
export class Subordinate extends Entity {
  @ApiProperty({ example: 'ENT-004' })
  superiorId!: string
}
