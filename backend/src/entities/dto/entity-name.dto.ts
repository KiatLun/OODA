import { ApiProperty } from '@nestjs/swagger'
import { IsNotEmpty, IsString, MaxLength } from 'class-validator'
import { Trim } from '../../common/trim.decorator'

/** Body for creating or renaming an Entity. The name is trimmed. */
export class EntityNameDto {
  @ApiProperty({ example: '11th Brigade', maxLength: 200 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string
}
