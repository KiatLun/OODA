import { Module } from '@nestjs/common'
import { NeogmaModule } from '@neogma/nest'
import { EntitiesController } from './entities.controller'
import { EntitiesService } from './entities.service'
import { EntityNode } from './entity.node'
import { EntityRepository } from './entity.repository'

@Module({
  imports: [NeogmaModule.forFeature([EntityNode])],
  controllers: [EntitiesController],
  providers: [EntitiesService, EntityRepository],
  exports: [EntityRepository],
})
export class EntitiesModule {}
