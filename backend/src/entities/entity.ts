import { ApiProperty } from '@nestjs/swagger'

/** An Entity as the API returns it. */
export class Entity {
  @ApiProperty({ example: 'ENT-001' })
  entityId!: string

  @ApiProperty({ example: 'Army HQ' })
  name!: string
}
