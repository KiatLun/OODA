import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger'
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator'
import { Trim } from '../../common/trim.decorator'
import { CAPABILITY_NAME_MAX_LENGTH, CATEGORY_NAME_MAX_LENGTH } from '../capability.nodes'

/** Body for creating a Capability. Values are trimmed. */
export class CreateCapabilityDto {
  @ApiProperty({ example: 'Radio', maxLength: CAPABILITY_NAME_MAX_LENGTH })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(CAPABILITY_NAME_MAX_LENGTH)
  name!: string

  @ApiProperty({
    example: 'Transmission',
    maxLength: CATEGORY_NAME_MAX_LENGTH,
    description: 'Category name. The category is created if it does not exist yet.',
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(CATEGORY_NAME_MAX_LENGTH)
  category!: string
}

/** Skips validation only when the field is absent; `null` is still rejected. */
const IfPresent = () => ValidateIf((_, value) => value !== undefined)

/** Body for renaming a Capability and/or moving it to another category. */
export class UpdateCapabilityDto {
  @ApiPropertyOptional({ example: 'HF Radio', maxLength: CAPABILITY_NAME_MAX_LENGTH })
  @IfPresent()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(CAPABILITY_NAME_MAX_LENGTH)
  name?: string

  @ApiPropertyOptional({
    example: 'Communication Service',
    maxLength: CATEGORY_NAME_MAX_LENGTH,
    description: 'Moves the Capability to this category, replacing its old one.',
  })
  @IfPresent()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(CATEGORY_NAME_MAX_LENGTH)
  category?: string
}
