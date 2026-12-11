import { Module } from '@nestjs/common'
import { CsvImportController } from './csv-import.controller'
import { CapabilitiesModule } from '../capabilities/capabilities.module'
import { EntitiesModule } from '../entities/entities.module'
import { CsvImportService } from './csv-import.service'

@Module({
  imports: [EntitiesModule, CapabilitiesModule],
  controllers: [CsvImportController],
  providers: [CsvImportService],
})
export class CsvImportModule {}
