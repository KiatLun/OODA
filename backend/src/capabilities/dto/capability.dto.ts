import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger'
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator'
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

/** Skips validation only when the field is absent; `null` is still rejected. */
const IfPresent = () => ValidateIf((_, value) => value !== undefined)

/** Body for renaming a Capability and/or moving it to another category. */
export class UpdateCapabilityDto {
  @ApiPropertyOptional({ example: 'HF Radio', maxLength: 200 })
  @IfPresent()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string

  @ApiPropertyOptional({
    example: 'Communication Service',
    maxLength: 100,
    description: 'Moves the Capability to this category, replacing its old one.',
  })
  @IfPresent()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category?: string
}
