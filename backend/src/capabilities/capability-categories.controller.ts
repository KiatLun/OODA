import { Controller, Get } from '@nestjs/common'
import { ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { CapabilitiesService } from './capabilities.service'
import { CapabilityCategory } from './capability'

@ApiTags('capability-categories')
@Controller('capability-categories')
export class CapabilityCategoriesController {
  constructor(private readonly capabilitiesService: CapabilitiesService) {}

  @Get()
  @ApiOkResponse({ type: [CapabilityCategory] })
  findAll(): Promise<CapabilityCategory[]> {
    return this.capabilitiesService.findAllCategories()
  }
}
