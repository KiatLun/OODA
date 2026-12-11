import { Module } from '@nestjs/common'
import { NeogmaModule } from '@neogma/nest'
import { CapabilitiesController } from './capabilities.controller'
import { CapabilityCategoriesController } from './capability-categories.controller'
import { CapabilitiesService } from './capabilities.service'
import { CapabilityCategoryNode, CapabilityNode } from './capability.nodes'
import { CapabilityRepository } from './capability.repository'

@Module({
  imports: [NeogmaModule.forFeature([CapabilityCategoryNode, CapabilityNode])],
  controllers: [CapabilitiesController, CapabilityCategoriesController],
  providers: [CapabilitiesService, CapabilityRepository],
  exports: [CapabilityRepository],
})
export class CapabilitiesModule {}
