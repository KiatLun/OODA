import { ApiProperty } from '@nestjs/swagger'
import { IsNotEmpty, IsString } from 'class-validator'
import { Trim } from '../../common/trim.decorator'

export class SetSuperiorDto {
  @ApiProperty({ example: 'ENT-002', description: 'The Entity to place this one directly under.' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  superiorId!: string
}
