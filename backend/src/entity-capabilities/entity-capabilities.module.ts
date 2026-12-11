import { Module } from '@nestjs/common'
import { EntityCapabilitiesController } from './entity-capabilities.controller'
import { EntityCapabilitiesService } from './entity-capabilities.service'
import { EntityCapabilityRepository } from './entity-capability.repository'

@Module({
  controllers: [EntityCapabilitiesController],
  providers: [EntityCapabilitiesService, EntityCapabilityRepository],
  exports: [EntityCapabilityRepository],
})
export class EntityCapabilitiesModule {}
