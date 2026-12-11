import { Body, Controller, Delete, Get, HttpCode, Param, Put, Query } from '@nestjs/common'
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger'
import { Entity } from '../entities/entity'
import { SetSuperiorDto } from './dto/set-superior.dto'
import { SubordinatesQueryDto } from './dto/subordinates-query.dto'
import { Subordinate } from './subordinate'
import { SubordinationService } from './subordination.service'

@ApiTags('subordination')
@Controller('entities/:entityId')
export class SubordinationController {
  constructor(private readonly subordinationService: SubordinationService) {}

  @Put('superior')
  @ApiOperation({ summary: "Set or move an Entity's superior, replacing any existing one" })
  @ApiOkResponse({ type: [Entity], description: 'The new chain of command, nearest first.' })
  @ApiBadRequestResponse()
  @ApiNotFoundResponse({ description: 'The Entity or the superior does not exist.' })
  @ApiConflictResponse({ description: 'The change would create a loop.' })
  setSuperior(
    @Param('entityId') entityId: string,
    @Body() body: SetSuperiorDto
  ): Promise<Entity[]> {
    return this.subordinationService.setSuperior(entityId, body.superiorId)
  }

  @Delete('superior')
  @HttpCode(204)
  @ApiOperation({ summary: "Clear an Entity's superior, making it top-level" })
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  clearSuperior(@Param('entityId') entityId: string): Promise<void> {
    return this.subordinationService.clearSuperior(entityId)
  }

  @Get('chain-of-command')
  @ApiOperation({ summary: 'The Entities above this one, nearest first, up to the top' })
  @ApiOkResponse({ type: [Entity] })
  @ApiNotFoundResponse()
  chainOfCommand(@Param('entityId') entityId: string): Promise<Entity[]> {
    return this.subordinationService.chainOfCommand(entityId)
  }

  @Get('subordinates')
  @ApiOperation({ summary: 'The Entities below this one, directly or at any depth' })
  @ApiOkResponse({ type: [Subordinate] })
  @ApiNotFoundResponse()
  subordinates(
    @Param('entityId') entityId: string,
    @Query() query: SubordinatesQueryDto
  ): Promise<Subordinate[]> {
    return this.subordinationService.subordinates(entityId, query.scope ?? 'direct')
  }
}
