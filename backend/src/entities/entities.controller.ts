import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common'
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger'
import { EntityNameDto } from './dto/entity-name.dto'
import { EntitiesService } from './entities.service'
import { Entity } from './entity'

@ApiTags('entities')
@Controller('entities')
export class EntitiesController {
  constructor(private readonly entitiesService: EntitiesService) {}

  @Post()
  @ApiCreatedResponse({ type: Entity, description: 'Created, with the next generated Entity ID.' })
  @ApiBadRequestResponse({ description: 'The name is missing, empty or too long.' })
  create(@Body() body: EntityNameDto): Promise<Entity> {
    return this.entitiesService.create(body.name)
  }

  @Get()
  @ApiOkResponse({ type: [Entity] })
  findAll(): Promise<Entity[]> {
    return this.entitiesService.findAll()
  }

  @Get(':entityId')
  @ApiOkResponse({ type: Entity })
  @ApiNotFoundResponse()
  findOne(@Param('entityId') entityId: string): Promise<Entity> {
    return this.entitiesService.findById(entityId)
  }

  @Patch(':entityId')
  @ApiOkResponse({ type: Entity, description: 'Renamed.' })
  @ApiBadRequestResponse()
  @ApiNotFoundResponse()
  rename(@Param('entityId') entityId: string, @Body() body: EntityNameDto): Promise<Entity> {
    return this.entitiesService.rename(entityId, body.name)
  }

  @Delete(':entityId')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Deleted, along with all its relationships.' })
  @ApiNotFoundResponse()
  delete(@Param('entityId') entityId: string): Promise<void> {
    return this.entitiesService.delete(entityId)
  }
}
