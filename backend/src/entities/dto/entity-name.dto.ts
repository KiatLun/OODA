import { ApiProperty } from '@nestjs/swagger'
import { IsNotEmpty, IsString, MaxLength } from 'class-validator'
import { Trim } from '../../common/trim.decorator'
import { ENTITY_NAME_MAX_LENGTH } from '../entity.node'

/** Body for creating or renaming an Entity. The name is trimmed. */
export class EntityNameDto {
  @ApiProperty({ example: '11th Brigade', maxLength: ENTITY_NAME_MAX_LENGTH })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(ENTITY_NAME_MAX_LENGTH)
  name!: string
}
