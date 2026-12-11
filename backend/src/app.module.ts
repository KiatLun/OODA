import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { CapabilitiesModule } from './capabilities/capabilities.module'
import { DatabaseModule } from './database/database.module'
import { EntitiesModule } from './entities/entities.module'
import { EntityCapabilitiesModule } from './entity-capabilities/entity-capabilities.module'
import { HealthModule } from './health/health.module'
import { SubordinationModule } from './subordination/subordination.module'

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    HealthModule,
    EntitiesModule,
    CapabilitiesModule,
    SubordinationModule,
    EntityCapabilitiesModule,
  ],
})
export class AppModule {}
