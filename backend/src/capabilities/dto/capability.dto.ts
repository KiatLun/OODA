import { ApiProperty, PartialType } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsNotEmpty, IsString, MaxLength } from 'class-validator'

const trim = Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))

/** Body for creating a Capability. Values are trimmed. */
export class CreateCapabilityDto {
  @ApiProperty({ example: 'Radio', maxLength: 200 })
  @trim
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string

  @ApiProperty({
    example: 'Transmission',
    maxLength: 100,
    description: 'Category name. The category is created if it does not exist yet.',
  })
  @trim
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category!: string
}

/** Body for renaming a Capability and/or moving it to another category. */
export class UpdateCapabilityDto extends PartialType(CreateCapabilityDto) {}
