import { Module } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { NeogmaModule } from '@neogma/nest'
import { neo4jConnectionFrom } from '../config/neo4j.config'
import { GraphSchemaService } from './graph-schema.service'

@Module({
  imports: [
    NeogmaModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({ connection: neo4jConnectionFrom(config) }),
    }),
  ],
  providers: [GraphSchemaService],
})
export class DatabaseModule {}
