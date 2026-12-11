import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common'
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger'
import { CapabilitiesService } from './capabilities.service'
import { Capability, CapabilityCategory } from './capability'
import { CreateCapabilityDto, UpdateCapabilityDto } from './dto/capability.dto'

@ApiTags('capabilities')
@Controller('capabilities')
export class CapabilitiesController {
  constructor(private readonly capabilities: CapabilitiesService) {}

  @Post()
  @ApiCreatedResponse({ type: Capability, description: 'Created, with the next generated ID.' })
  @ApiBadRequestResponse()
  create(@Body() body: CreateCapabilityDto): Promise<Capability> {
    return this.capabilities.create(body.name, body.category)
  }

  @Get()
  @ApiOkResponse({ type: [Capability] })
  findAll(): Promise<Capability[]> {
    return this.capabilities.findAll()
  }

  @Get(':capabilityId')
  @ApiOkResponse({ type: Capability })
  @ApiNotFoundResponse()
  findOne(@Param('capabilityId') capabilityId: string): Promise<Capability> {
    return this.capabilities.findById(capabilityId)
  }

  @Patch(':capabilityId')
  @ApiOkResponse({
    type: Capability,
    description: 'Renamed and/or moved. A new category replaces the old one.',
  })
  @ApiBadRequestResponse()
  @ApiNotFoundResponse()
  update(
    @Param('capabilityId') capabilityId: string,
    @Body() body: UpdateCapabilityDto
  ): Promise<Capability> {
    return this.capabilities.update(capabilityId, body)
  }

  @Delete(':capabilityId')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Deleted, along with all its relationships.' })
  @ApiNotFoundResponse()
  delete(@Param('capabilityId') capabilityId: string): Promise<void> {
    return this.capabilities.delete(capabilityId)
  }
}

@ApiTags('capabilities')
@Controller('capability-categories')
export class CapabilityCategoriesController {
  constructor(private readonly capabilities: CapabilitiesService) {}

  @Get()
  @ApiOkResponse({ type: [CapabilityCategory] })
  findAll(): Promise<CapabilityCategory[]> {
    return this.capabilities.findAllCategories()
  }
}
