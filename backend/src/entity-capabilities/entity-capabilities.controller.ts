import { Controller, Delete, Get, HttpCode, Param, Put } from '@nestjs/common'
import {
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger'
import { Capability, CapabilityCategory } from '../capabilities/capability'
import { EntityCapabilitiesService } from './entity-capabilities.service'

@ApiTags('entity capabilities')
@Controller('entities/:entityId')
export class EntityCapabilitiesController {
  constructor(private readonly entityCapabilitiesService: EntityCapabilitiesService) {}

  @Get('capabilities')
  @ApiOperation({ summary: "An Entity's Capabilities, each with its category" })
  @ApiOkResponse({ type: [Capability] })
  @ApiNotFoundResponse()
  capabilities(@Param('entityId') entityId: string): Promise<Capability[]> {
    return this.entityCapabilitiesService.capabilitiesOf(entityId)
  }

  @Put('capabilities/:capabilityId')
  @ApiOperation({ summary: 'Give an Entity a Capability (does nothing if it already has it)' })
  @ApiOkResponse({ type: [Capability], description: "The Entity's Capabilities afterwards." })
  @ApiNotFoundResponse({ description: 'The Entity or the Capability does not exist.' })
  add(
    @Param('entityId') entityId: string,
    @Param('capabilityId') capabilityId: string
  ): Promise<Capability[]> {
    return this.entityCapabilitiesService.add(entityId, capabilityId)
  }

  @Delete('capabilities/:capabilityId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a Capability from an Entity (the Capability itself stays)' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'The Entity or the Capability does not exist.' })
  remove(
    @Param('entityId') entityId: string,
    @Param('capabilityId') capabilityId: string
  ): Promise<void> {
    return this.entityCapabilitiesService.remove(entityId, capabilityId)
  }

  @Get('capability-categories')
  @ApiOperation({ summary: "An Entity's Capability Categories, worked out from its Capabilities" })
  @ApiOkResponse({ type: [CapabilityCategory] })
  @ApiNotFoundResponse()
  categories(@Param('entityId') entityId: string): Promise<CapabilityCategory[]> {
    return this.entityCapabilitiesService.categoriesOf(entityId)
  }
}
