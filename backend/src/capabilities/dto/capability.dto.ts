import { ApiProperty, PartialType } from '@nestjs/swagger'
import { IsNotEmpty, IsString, MaxLength } from 'class-validator'
import { Trim } from '../../common/trim.decorator'

/** Body for creating a Capability. Values are trimmed. */
export class CreateCapabilityDto {
  @ApiProperty({ example: 'Radio', maxLength: 200 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string

  @ApiProperty({
    example: 'Transmission',
    maxLength: 100,
    description: 'Category name. The category is created if it does not exist yet.',
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category!: string
}

/** Body for renaming a Capability and/or moving it to another category. */
export class UpdateCapabilityDto extends PartialType(CreateCapabilityDto) {}
