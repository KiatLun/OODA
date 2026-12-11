import { ApiProperty } from '@nestjs/swagger'

/** A Capability as the API returns it, with the name of its category. */
export class Capability {
  @ApiProperty({ example: 'CAP-001' })
  capabilityId!: string

  @ApiProperty({ example: 'Radio' })
  name!: string

  @ApiProperty({ example: 'Transmission' })
  category!: string
}

export class CapabilityCategory {
  @ApiProperty({ example: 'Transmission' })
  name!: string
}
