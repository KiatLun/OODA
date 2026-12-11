import { Module } from '@nestjs/common'
import { SubordinationController } from './subordination.controller'
import { SubordinationRepository } from './subordination.repository'
import { SubordinationService } from './subordination.service'

@Module({
  controllers: [SubordinationController],
  providers: [SubordinationService, SubordinationRepository],
  exports: [SubordinationRepository],
})
export class SubordinationModule {}
